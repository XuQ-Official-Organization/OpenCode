import test from "node:test";
import assert from "node:assert/strict";
import { buildLaunchPlan, createSupervisor } from "../src/supervisor.mjs";

// Graceful-shutdown regression tests (master prompt 5D): stop() must await
// real child exit — SIGTERM first, SIGKILL escalation after shutdownGraceMs —
// and must never report STOPPED while the child still runs (snapshot restore
// and the single-writer invariant depend on truthful state).

const plan = buildLaunchPlan({ binaryPath: "/opt/opencode", port: 4096 });
const okPreflight = () => ({ ok: true, reported: "opencode 2.5.1" });
const okProbe = async () => ({ ok: true, status: 200 });

function coopChild(pid = 5050) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    kill(sig) { this.signals.push(sig); handlers.exit?.(0); },
  };
}

function stubbornChild(pid = 5150) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    once(ev, fn) { handlers[ev] = fn; },
    kill(sig) {
      this.signals.push(sig);
      if (sig === "SIGKILL") handlers.exit?.(137);
      // SIGTERM deliberately ignored (wedged child).
    },
  };
}

async function runningSupervisor(child, graceMs) {
  const sup = createSupervisor({
    plan, spawnImpl: () => child, preflightImpl: okPreflight, healthProbe: okProbe,
    shutdownGraceMs: graceMs,
  });
  sup.start();
  const r = await sup.waitReady({ timeoutMs: 2_000, intervalMs: 5 });
  assert.equal(r.ready, true);
  assert.equal(sup.state, "RUNNING");
  return sup;
}

test("stop: cooperative child exits on SIGTERM, forced=false, STOPPED only after exit", async () => {
  const child = coopChild();
  const sup = await runningSupervisor(child, 500);
  const res = await sup.stop();
  assert.deepEqual(child.signals, ["SIGTERM"]);
  assert.equal(res.ok, true);
  assert.equal(res.forced, false);
  assert.equal(sup.state, "STOPPED");
  const ev = sup.events.find((e) => e.event === "process.stopped");
  assert.equal(ev.pid, 5050);
  assert.equal(ev.forced, false);
  // Idempotent: second stop is a no-op success.
  const again = await sup.stop();
  assert.equal(again.alreadyStopped, true);
});

test("stop: child ignoring SIGTERM is escalated to SIGKILL after grace, forced=true", async () => {
  const graceMs = 80;
  const child = stubbornChild();
  const sup = await runningSupervisor(child, graceMs);
  const t0 = Date.now();
  const res = await sup.stop();
  const elapsed = Date.now() - t0;
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(res.forced, true);
  assert.ok(elapsed >= 60, `stop waited for grace before escalating (elapsed=${elapsed}ms)`);
  assert.equal(sup.state, "STOPPED");
  const ev = sup.events.find((e) => e.event === "process.stopped");
  assert.equal(ev.forced, true);
});

// Multi-listener child double: supports several "exit" subscribers (like a
// real ChildProcess), exits only when emitExit is called by the test.
function lateExitChild(pid = 5252) {
  const handlers = {};
  return {
    pid,
    signals: [],
    on(ev, fn) { (handlers[ev] ??= []).push(fn); },
    kill(sig) { this.signals.push(sig); /* never exits on its own */ },
    emitExit(code) { for (const fn of handlers.exit ?? []) fn(code); },
  };
}

test("stop: unconfirmable child fails closed — STOPPING retained, start refused, late-exit retry succeeds", async () => {
  const child = lateExitChild();
  const sup = await runningSupervisor(child, 60);
  const res = await sup.stop();
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(res.ok, false);
  assert.equal(res.forced, true);
  assert.equal(res.exitObserved, false);
  assert.equal(res.reason, "child-exit-unconfirmed");
  assert.equal(sup.state, "STOPPING"); // never falsely STOPPED while child may run
  assert.ok(sup.events.some((e) => e.event === "process.stop_unconfirmed"));
  // Overlapping generation refused while termination is unconfirmed (§7 B1).
  assert.throws(() => sup.start(), /unconfirmed/);
  // Late exit arrives (SIGKILL eventually lands): retry stop() finalizes.
  child.emitExit(137);
  const res2 = await sup.stop();
  assert.equal(res2.ok, true);
  assert.equal(sup.state, "STOPPED");
});

test("stop: concurrent stop() calls share one termination (single signal sequence)", async () => {
  const child = stubbornChild();
  const sup = await runningSupervisor(child, 60);
  const [a, b] = await Promise.all([sup.stop(), sup.stop()]);
  assert.deepEqual(child.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.forced, true);
  assert.equal(b.forced, true);
  assert.equal(sup.state, "STOPPED");
});

test("start: concurrent start while RUNNING is refused (no overlapping generations)", async () => {
  const sup = await runningSupervisor(coopChild(), 500);
  assert.throws(() => sup.start(), /cannot start from state RUNNING/);
  await sup.stop();
  assert.equal(sup.state, "STOPPED");
});

test("waitReady: readiness timeout with unconfirmable child fails closed (no unsafe restart)", async () => {
  const child = lateExitChild();
  const sup = createSupervisor({
    plan, spawnImpl: () => child, preflightImpl: okPreflight,
    healthProbe: async () => { throw new Error("connect ECONNREFUSED"); },
    shutdownGraceMs: 60,
  });
  sup.start();
  const r = await sup.waitReady({ timeoutMs: 120, intervalMs: 10 });
  assert.equal(r.ready, false);
  assert.equal(r.reason, "ready-timeout-exit-unconfirmed");
  assert.equal(sup.state, "STOPPING");
  assert.throws(() => sup.start(), /unconfirmed/);
  child.emitExit(1);
  const s = await sup.stop();
  assert.equal(s.ok, true);
  assert.equal(sup.state, "STOPPED");
});
