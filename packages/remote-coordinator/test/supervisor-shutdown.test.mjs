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

test("stop: child that never exits even on SIGKILL does not hang forever", async () => {
  const handlers = {};
  const immortal = {
    pid: 5252,
    signals: [],
    on(ev, fn) { handlers[ev] = fn; },
    kill(sig) { this.signals.push(sig); /* never exits */ },
  };
  const sup = await runningSupervisor(immortal, 60);
  const res = await sup.stop();
  assert.deepEqual(immortal.signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(res.ok, true);
  assert.equal(res.forced, true);
  assert.equal(sup.state, "STOPPED");
});
