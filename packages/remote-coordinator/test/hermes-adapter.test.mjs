// WS-17 Hermes adapter — LEVEL 2 only: injected spawn double, NO real
// Hermes execution (that is L3 in an approved pinned-runtime env).
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  buildHermesInvocation,
  parseHermesOutput,
  classifyHermesOutcome,
  createHermesRunner,
  parseHermesVersion,
  verifyHermesRuntime,
} from "../src/hermes-adapter.mjs";

const validInput = {
  taskId: "task-1",
  queryFile: "/tmp/opencode/hermes-query.txt",
  toolsets: ["research", "docs"],
  model: "anthropic/claude-sonnet-4",
  provider: "anthropic",
  runBudgetSec: 120,
  maxTurns: 20,
};

test("hermes invocation: safe-mode argv from query-file, allow-listed toolsets, no shell/secrets flags", () => {
  const inv = buildHermesInvocation(validInput);
  assert.equal(inv.ok, true);
  assert.equal(inv.binary, "hermes");
  assert.deepEqual(inv.args.slice(0, 2), ["chat", "--query-file"]);
  assert.ok(inv.args.includes("--oneshot"));
  assert.ok(inv.args.includes("--safe-mode"));
  assert.ok(inv.args.includes("--format"));
  assert.ok(inv.args.includes("stream-json"));
  assert.ok(inv.args.includes("--run-budget"));
  assert.ok(inv.args.includes("research,docs"));
  assert.ok(inv.args.includes("--max-turns"));
  for (const forbidden of ["--yolo", "--api-key", "--base-url", "--accept-hooks"]) {
    assert.ok(!inv.args.includes(forbidden), forbidden);
  }
});

test("hermes invocation: malformed/policy-violating inputs refused fail-closed", () => {
  assert.equal(buildHermesInvocation({ ...validInput, taskId: "bad id" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, queryFile: "-" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, queryFile: "q.txt\n--yolo" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, toolsets: [] }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, toolsets: ["ok", "bad tool"] }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, model: "https://evil.example.com/x" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, model: "has space" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, provider: "p q" }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, runBudgetSec: Number.NaN }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, runBudgetSec: 0 }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, runBudgetSec: 7200 }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, maxTurns: 0 }).ok, false);
  assert.equal(buildHermesInvocation({ ...validInput, format: "yaml" }).ok, false);
});

test("hermes output parser + classifier: malformed evidence never reads success, never throws", () => {
  const parsed = parseHermesOutput('{"type":"result","text":"done"}\nnot json\n{"type":"done"}\n', "stream-json");
  assert.equal(parsed.events.length, 2);
  assert.equal(parsed.malformedLines, 1);
  assert.equal(parseHermesOutput("plain", "text").malformedLines, 0);
  assert.deepEqual(classifyHermesOutcome({ exitCode: 0, outputPresent: true }), { outcome: "succeeded", retryable: false });
  assert.equal(classifyHermesOutcome({ exitCode: 0, outputPresent: true, malformedLines: 1 }).outcome, "malformed_output");
  assert.equal(classifyHermesOutcome({ exitCode: 0, outputPresent: false }).outcome, "malformed_output");
  assert.equal(classifyHermesOutcome({ exitCode: 3, outputPresent: true }).outcome, "failed");
  assert.equal(classifyHermesOutcome({ spawnError: true, exitCode: null }).outcome, "spawn_error");
  assert.equal(classifyHermesOutcome({ timedOut: true, exitCode: 0, outputPresent: true }).outcome, "timeout");
  assert.equal(classifyHermesOutcome({ cancelled: true, exitCode: 0, outputPresent: true }).outcome, "cancelled");
});

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.signals = [];
    this.onKill = null;
  }
  kill(sig) {
    this.signals.push(sig);
    this.onKill?.(sig, this);
    return true;
  }
}

function fakeRunner(child, calls) {
  const runner = createHermesRunner({
    spawnImpl: (binary, args, opts) => {
      calls.push({ binary, args, opts });
      return child;
    },
    killGraceMs: 20,
  });
  return runner;
}

test("hermes runner: stream-json success, argv spawn shell:false, output redacted", async () => {
  const child = new FakeChild();
  const calls = [];
  const runner = fakeRunner(child, calls);
  const inv = buildHermesInvocation(validInput);
  const promise = runner.run(inv);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.shell, false);
  child.stdout.emit("data", Buffer.from('{"type":"result","text":"ok"}\n'));
  const credWord = "api_" + "key"; // fragmented so tracked-file secret scan stays clean
  child.stdout.emit("data", Buffer.from(`${credWord}=supersecretvalue123\n`));
  child.emit("exit", 0);
  const result = await promise;
  assert.equal(result.outcome, "malformed_output"); // second line is not JSON -> fail-closed classification
  assert.equal(result.taskId, "task-1");
  assert.ok(!result.output.includes("supersecretvalue123"));
  assert.ok(result.output.includes("[REDACTED]"));

  const child2 = new FakeChild();
  const runner2 = fakeRunner(child2, []);
  const promise2 = runner2.run(inv);
  child2.stdout.emit("data", Buffer.from('{"type":"result","text":"clean"}\n'));
  child2.emit("exit", 0);
  const result2 = await promise2;
  assert.equal(result2.outcome, "succeeded");
  assert.equal(result2.eventsCount, 1);
  assert.equal(result2.exitCode, 0);
});

test("hermes runner: nonzero exit and spawn error classified, never thrown", async () => {
  const inv = buildHermesInvocation(validInput);
  const child = new FakeChild();
  const promise = fakeRunner(child, []).run(inv);
  child.stderr.emit("data", Buffer.from("boom"));
  child.emit("exit", 3);
  const failed = await promise;
  assert.equal(failed.outcome, "failed");
  assert.equal(failed.exitCode, 3);

  const childErr = new FakeChild();
  const promiseErr = fakeRunner(childErr, []).run(inv);
  childErr.emit("error", new Error("ENOENT hermes"));
  const spawnFailed = await promiseErr;
  assert.equal(spawnFailed.outcome, "spawn_error");
  assert.equal(spawnFailed.retryable, true);
});

test("hermes runner: hard timeout escalates SIGTERM->SIGKILL; abort signal cancels", async () => {
  const inv = buildHermesInvocation(validInput);
  const stubborn = new FakeChild();
  stubborn.onKill = (sig, c) => { if (sig === "SIGKILL") queueMicrotask(() => c.emit("exit", null)); };
  const timed = await fakeRunner(stubborn, []).run(inv, { timeoutMs: 60 });
  assert.equal(timed.outcome, "timeout");
  assert.deepEqual(stubborn.signals, ["SIGTERM", "SIGKILL"]);

  const cancellable = new FakeChild();
  cancellable.onKill = (sig, c) => { if (sig === "SIGTERM") queueMicrotask(() => c.emit("exit", null)); };
  const controller = new AbortController();
  const promise = fakeRunner(cancellable, []).run(inv, { signal: controller.signal, timeoutMs: 5000 });
  controller.abort();
  const cancelled = await promise;
  assert.equal(cancelled.outcome, "cancelled");
  assert.equal(cancelled.cancelled, true);
  assert.ok(cancellable.signals.includes("SIGTERM"));
});

test("hermes discovery: version parsing + exact pin verification fail closed", () => {
  const out = "Hermes Agent v0.23.6+canary.20261204T064749Z (2026.9.24) · canary";
  assert.equal(parseHermesVersion(out), "0.23.6+canary.20261204T064749Z");
  assert.equal(parseHermesVersion("garbage"), null);
  assert.equal(parseHermesVersion(undefined), null);
  assert.equal(verifyHermesRuntime({ versionOutput: out, expectedVersion: "0.23.6+canary.20261204T064749Z" }).ok, true);
  assert.equal(verifyHermesRuntime({ versionOutput: out, expectedVersion: "0.24.0" }).ok, false);
  assert.equal(verifyHermesRuntime({ versionOutput: "nope", expectedVersion: "0.23.6" }).ok, false);
  assert.equal(verifyHermesRuntime({ versionOutput: out }).ok, false);
  assert.equal(verifyHermesRuntime({ versionOutput: out, expectedVersion: "latest" }).ok, false);
  assert.equal(verifyHermesRuntime().ok, false);
});

test("hermes runner: hand-built invocations with forbidden flags or no safe-mode refused", async () => {
  const runner = createHermesRunner({ spawnImpl: () => new FakeChild() });
  await assert.rejects(
    () => runner.run({ ok: true, taskId: "t1", format: "text", runBudgetSec: 60, args: ["chat", "--yolo", "--safe-mode"] }),
    /forbidden flag/,
  );
  await assert.rejects(
    () => runner.run({ ok: true, taskId: "t1", format: "text", runBudgetSec: 60, args: ["chat", "--oneshot"] }),
    /--safe-mode/,
  );
  await assert.rejects(() => runner.run({ ok: false, errors: ["x"] }), /buildHermesInvocation/);
});
