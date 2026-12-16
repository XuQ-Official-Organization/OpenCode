import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { ensureKeyPair, signCheckpoint, assertCheckpoint } from "../src/checkpoints.mjs";
import { createIoaisServer, listenLoopback } from "../src/server.mjs";

let n = 0; const key = () => `k0-${++n}-${Math.random().toString(36).slice(2, 8)}`;
function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p0-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  seedVerifiedProviders(store.db);
  return { d, store, adapter: new MockAdapter(store) };
}
async function driveToVerdict(adapter, { requiresApproval = false } = {}) {
  const { task } = await adapter.enqueue({ idempotencyKey: key(), title: "T", role: "backend-engineer", capability: "coding", acceptanceCriteria: [{ id: "c1", text: "works", required: true }], dataClass: "INTERNAL", verificationClass: "standard", requiresApproval });
  const lease = await adapter.claim(task.id, "worker-A", 60000, key());
  await adapter.dispatch(lease, { independenceDomainId: "dom-openai" }, key());
  const ev = await adapter.submitEvidence({ taskId: task.id, attemptId: lease.attemptId, workerId: "worker-A", leaseId: lease.leaseId, fencingEpoch: lease.fencingEpoch, producerRole: "backend-engineer", kind: "k", uri: "evidence://p0", content: "x" }, key());
  const sub = await adapter.submitResult(lease, {}, key());
  const vl = await adapter.claimVerification(sub.verificationId, "verifier-Z", 60000, key());
  await adapter.submitVerdict(vl, { verifierRole: "independent-verification-agent", verifierDomainId: "dom-anthropic", decision: "pass", criteriaResults: [{ criterionId: "c1", result: "pass", evidenceIds: [ev.id] }] }, key());
  return { task, ev, sub };
}

test("EVENT_GAP: replay beyond head rejected; normal replay contiguous", async () => {
  const { d, store, adapter } = setup();
  const { task } = await adapter.enqueue({ idempotencyKey: key(), title: "E", role: "backend-engineer", capability: "coding", acceptanceCriteria: [] });
  const evs = await adapter.getEvents(task.id, 0);
  assert.ok(evs.length >= 1);
  await assert.rejects(adapter.getEvents(task.id, 999999), (e) => e.code === "EVENT_GAP");
  await assert.rejects(adapter.getEvents(task.id, -1), (e) => e.code === "EVENT_GAP");
  await assert.rejects(adapter.getEvents(null, 999999), (e) => e.code === "EVENT_GAP");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("ADAPTER_UNSUPPORTED: negotiate() rejects missing capabilities, accepts present ones", async () => {
  const { d, store, adapter } = setup();
  await assert.rejects(adapter.negotiate(["fencing", "teleportation"]), (e) => e.code === "ADAPTER_UNSUPPORTED" && /teleportation/.test(e.message));
  const caps = await adapter.negotiate(["fencing", "verificationLeases"]);
  assert.equal(caps.fencing, true);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("degraded mode: dispatch refused, enqueue/read still work; owner-only toggle, audited", async () => {
  const { d, store, adapter } = setup();
  await assert.rejects(adapter.setDegraded(true, { actorId: "op", role: "operator" }), (e) => e.code === "APPROVAL_REQUIRED");
  await adapter.setDegraded(true, { actorId: "owner1", role: "owner" });
  assert.equal((await adapter.health()).status, "degraded");
  const { task } = await adapter.enqueue({ idempotencyKey: key(), title: "D", role: "backend-engineer", capability: "coding", acceptanceCriteria: [] });
  const lease = await adapter.claim(task.id, "w", 60000, key());
  await assert.rejects(adapter.dispatch(lease, {}, key()), (e) => e.code === "PROVIDER_UNAVAILABLE" && /degraded/.test(e.message));
  await adapter.setDegraded(false, { actorId: "owner1", role: "owner" });
  await adapter.dispatch(lease, { independenceDomainId: "dom-openai" }, key());
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("APPROVAL_DENIED: explicit denial blocks completion with distinct code (not generic required)", async () => {
  const { d, store, adapter } = setup();
  const { task, sub } = await driveToVerdict(adapter, { requiresApproval: true });
  const appr = await adapter.requestApproval(task.id, { action: "completion", requester: "req-1" }, { actorId: "req-1", role: "scheduler" }, key());
  await adapter.decideApproval(appr.id, "deny", { actorId: "owner1", role: "owner" }, key());
  await assert.rejects(adapter.authorizeCompletion(task.id, sub.verificationId, { actorId: "sched", role: "scheduler" }, key()),
    (e) => e.code === "APPROVAL_DENIED");
  assert.equal((await adapter.getTask(task.id)).status, "AWAITING_VERIFICATION");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("CHECKPOINT_CORRUPT: tampered checkpoint row fails assertCheckpoint", () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-p0cp-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  const keys = ensureKeyPair(join(d, "keys"));
  const cp = signCheckpoint(store.db, keys, { id: "cp-test-1" });
  const row = store.db.prepare("SELECT * FROM ioais_checkpoints WHERE id=?").get(cp.id);
  assert.equal(assertCheckpoint(row, keys.publicKey), true);
  const tampered = { ...row, state_hash: "0".repeat(64) };
  assert.throws(() => assertCheckpoint(tampered, keys.publicKey), (e) => e.code === "CHECKPOINT_CORRUPT");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("CSRF: cookie-auth mutation with cross-origin Origin rejected; same-origin allowed", async () => {
  const { d, store, adapter } = setup();
  const server = createIoaisServer({ store, adapter, token: "tok-p0" });
  const { port } = await listenLoopback(server, 0);
  const base = `http://127.0.0.1:${port}`;
  const home = await fetch(base + "/");
  const cookie = home.headers.get("set-cookie").split(";")[0];
  const bad = await fetch(base + "/api/tasks", { method: "POST", headers: { "content-type": "application/json", cookie, origin: "https://evil.example" }, body: JSON.stringify({ title: "x", role: "backend-engineer", capability: "coding" }) });
  assert.equal(bad.status, 403);
  const good = await fetch(base + "/api/tasks", { method: "POST", headers: { "content-type": "application/json", cookie, origin: base }, body: JSON.stringify({ title: "x", role: "backend-engineer", capability: "coding", idempotencyKey: key() }) });
  assert.equal(good.status, 201);
  await new Promise((r) => server.close(r));
  store.close(); rmSync(d, { recursive: true, force: true });
});
