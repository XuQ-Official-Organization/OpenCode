// Ephemeral-host checkpoint/recovery tests (spin-down simulation):
// local file loss/corruption + tampered/partial checkpoints must fail
// closed; a verified checkpoint must restore identical ledger state;
// a valid local ledger must never be downgraded. Store doubles are
// in-memory (LEVEL 2) — no network peer or Render service is claimed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { Ledger } from "../src/ledger.mjs";
import {
  probeLocalLedger, planBootRecovery, runCheckpoint, runBootRecovery, runBestEffortCheckpoint,
  CheckpointError, CHECKPOINT_PAYLOAD_KEY, CHECKPOINT_MANIFEST_KEY,
} from "../src/checkpoint.mjs";
import { createPeerNodeStore } from "../src/adapters/backup-peer.mjs";
import { sha256Hex } from "../src/backup.mjs";

const T = 1_700_000_900_000;
const KEY = randomBytes(32);

class MemoryStore {
  constructor() { this.map = new Map(); }
  async putObject(key, bytes) { this.map.set(key, Buffer.from(bytes)); return { ok: true, size: bytes.length }; }
  async getObject(key) { const b = this.map.get(key); return b ? Buffer.from(b) : null; }
  async headObject(key) { const b = this.map.get(key); return b ? { size: b.length, etag: `"${sha256Hex(b)}"` } : null; }
  async compareAndSwapObject(key, bytes, expectedEtag) {
    const current = this.map.get(key);
    const currentEtag = current ? `"${sha256Hex(current)}"` : null;
    if (currentEtag !== expectedEtag) return { ok: false };
    const copy = Buffer.from(bytes);
    this.map.set(key, copy);
    return { ok: true, etag: `"${sha256Hex(copy)}"` };
  }
}

function tmpLedger(t) {
  const dir = mkdtempSync(join(tmpdir(), "coord-checkpoint-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "ledger.db");
}

function seedLedger(path, taskId = "t1") {
  const l = new Ledger(path);
  l.createTask(
    { taskId, idempotencyKey: `k-${taskId}`, repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" },
    T,
  );
  l.close();
}

test("planBootRecovery decision table is fail-closed", () => {
  assert.equal(planBootRecovery({ localState: "valid" }).action, "keep-local");
  assert.equal(planBootRecovery({ localState: "valid", hasCheckpoint: true }).action, "keep-local");
  assert.equal(planBootRecovery({ localState: "missing", hasCheckpoint: true }).action, "restore-checkpoint");
  assert.equal(planBootRecovery({ localState: "corrupt", hasCheckpoint: true }).action, "restore-checkpoint");
  assert.equal(planBootRecovery({ localState: "missing", hasCheckpoint: false, allowBootstrap: true }).action, "bootstrap-empty");
  assert.equal(planBootRecovery({ localState: "missing", hasCheckpoint: false }).action, "fail-closed");
  assert.equal(planBootRecovery({ localState: "corrupt", hasCheckpoint: false }).action, "fail-closed");
  assert.equal(planBootRecovery({ localState: "corrupt", hasCheckpoint: false, allowBootstrap: 1 }).action, "fail-closed");
  assert.equal(planBootRecovery({ localState: "garbage", hasCheckpoint: true }).action, "fail-closed");
  assert.equal(planBootRecovery({}).action, "fail-closed");
  assert.equal(planBootRecovery().action, "fail-closed");
});

test("probeLocalLedger classifies missing/valid/corrupt/empty", (t) => {
  const path = tmpLedger(t);
  assert.equal(probeLocalLedger(path), "missing");
  seedLedger(path);
  assert.equal(probeLocalLedger(path), "valid");
  writeFileSync(path, "not a sqlite file at all");
  assert.equal(probeLocalLedger(path), "corrupt");
  writeFileSync(path, "");
  assert.equal(probeLocalLedger(path), "corrupt");
  assert.equal(probeLocalLedger(""), "corrupt");
  assert.equal(probeLocalLedger(undefined), "corrupt");
});

test("boot without checkpoint refuses unless bootstrap explicitly allowed", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY }),
    (e) => e instanceof CheckpointError && e.code === "no-valid-local-ledger-no-checkpoint",
  );
  assert.equal(existsSync(path), false);
  const r = await runBootRecovery({ ledgerPath: path, store, key: KEY, allowBootstrap: true });
  assert.equal(r.action, "bootstrap-empty");
  assert.equal(probeLocalLedger(path), "valid");
});

test("checkpoint roundtrip survives local loss (spin-down simulation)", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  const before = new Ledger(path).getTask("t1");
  const m = await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  assert.equal(m.readBackVerified, true);
  assert.match(m.snapshotId, new RegExp(`^checkpoint-${T}-`));
  assert.equal(m.writerWorkerId, "checkpoint");
  assert.equal(m.fencingEpoch, 0);
  assert.match(m.sha256, /^[0-9a-f]{64}$/);
  // Simulate spin-down/redeploy: local filesystem gone.
  rmSync(path, { force: true });
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
  const r = await runBootRecovery({ ledgerPath: path, store, key: KEY, expectedWriterWorkerId: "checkpoint", expectedFencingEpoch: 0, verifyWriterAuthority: async () => true });
  assert.equal(r.action, "restore-checkpoint");
  assert.equal(r.sha256, m.sha256);
  assert.equal(r.quarantinedPath, null);
  assert.equal(probeLocalLedger(path), "valid");
  const restored = new Ledger(path);
  const after = restored.getTask("t1");
  restored.close();
  assert.equal(after.task_id, before.task_id);
  assert.equal(after.state, before.state);
  assert.equal(after.repo_owner, before.repo_owner);
});

test("corrupt local ledger is quarantined and replaced from checkpoint", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  writeFileSync(path, "GARBAGE-CORRUPTION");
  const r = await runBootRecovery({ ledgerPath: path, store, key: KEY, now: T + 1, expectedWriterWorkerId: "checkpoint", expectedFencingEpoch: 0, verifyWriterAuthority: async () => true });
  assert.equal(r.action, "restore-checkpoint");
  assert.equal(r.quarantinedPath, `${path}.corrupt-${T + 1}`);
  assert.equal(readFileSync(r.quarantinedPath, "utf8"), "GARBAGE-CORRUPTION");
  assert.equal(probeLocalLedger(path), "valid");
});

test("tampered checkpoint payload refuses boot and creates no ledger", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  const manifest = JSON.parse(store.map.get(CHECKPOINT_MANIFEST_KEY).toString("utf8"));
  const payload = store.map.get(manifest.objectKey);
  payload[payload.length - 5] ^= 0xff;
  rmSync(path, { force: true });
  await assert.rejects(runBootRecovery({ ledgerPath: path, store, key: KEY, expectedWriterWorkerId: "checkpoint", expectedFencingEpoch: 0, verifyWriterAuthority: async () => true }), Error);
  assert.equal(existsSync(path), false);
});

test("partial checkpoint (payload without manifest) refuses boot", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  const manifest = JSON.parse(store.map.get(CHECKPOINT_MANIFEST_KEY).toString("utf8"));
  store.map.delete(CHECKPOINT_MANIFEST_KEY);
  // A new-format immutable payload without the "latest" manifest pointer
  // is an uncommitted orphan and must not be restored.
  rmSync(path, { force: true });
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY }),
    (e) => e instanceof CheckpointError && e.code === "no-valid-local-ledger-no-checkpoint",
  );
  assert.equal(store.map.has(manifest.objectKey), true);
  assert.equal(existsSync(path), false);
});

test("legacy fixed-key payload without a manifest is rejected as partial", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  await store.putObject(CHECKPOINT_PAYLOAD_KEY, Buffer.from("orphan-legacy"));
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY, allowBootstrap: true }),
    (e) => e instanceof CheckpointError && e.code === "checkpoint-partial",
  );
  assert.equal(existsSync(path), false);
});

test("overlapping checkpoint writes use distinct immutable payload keys", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  const outcomes = await Promise.allSettled([
    runCheckpoint({ ledgerPath: path, store, key: KEY, now: T, writerWorkerId: "worker-a", fencingEpoch: 4 }),
    runCheckpoint({ ledgerPath: path, store, key: KEY, now: T, writerWorkerId: "worker-b", fencingEpoch: 5 }),
  ]);
  const winners = outcomes.filter((x) => x.status === "fulfilled").map((x) => x.value);
  const losers = outcomes.filter((x) => x.status === "rejected").map((x) => x.reason);
  assert.equal(winners.length, 1, "only one writer may publish against the same manifest version");
  assert.equal(losers.length, 1);
  assert.ok(losers[0] instanceof CheckpointError);
  assert.equal(losers[0].code, "manifest-cas-conflict");
  const winner = winners[0];
  const ma = JSON.parse(store.map.get(CHECKPOINT_MANIFEST_KEY).toString("utf8"));
  assert.ok(store.map.has(`checkpoints/snapshots/${winner.snapshotId}.enc.json`));
  assert.equal(ma.snapshotId, winner.snapshotId);
});

test("valid local ledger is kept (never downgraded to checkpoint)", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path, "t1");
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  // Local progress after the checkpoint.
  const l = new Ledger(path);
  l.createTask(
    { taskId: "t2", idempotencyKey: "k-t2", repoOwner: "o", repoName: "r", branch: "main", baseCommit: "abc", operation: "edit_file" },
    T + 1,
  );
  l.close();
  const shaBefore = sha256Hex(readFileSync(path));
  const r = await runBootRecovery({ ledgerPath: path, store, key: KEY });
  assert.equal(r.action, "keep-local");
  assert.equal(sha256Hex(readFileSync(path)), shaBefore);
  const reopened = new Ledger(path);
  assert.equal(reopened.getTask("t2").task_id, "t2");
  reopened.close();
});

test("checkpoint works over the authenticated peer-store contract", async (t) => {
  const path = tmpLedger(t);
  const backing = new Map();
  const calls = [];
  const transport = {
    async put(key, bytes, { authorization } = {}) { calls.push({ op: "put", auth: !!authorization }); backing.set(key, Buffer.from(bytes)); },
    async putConditional(key, bytes, { authorization, ifMatch = null } = {}) {
      calls.push({ op: "putConditional", auth: !!authorization });
      const current = backing.get(key);
      const currentEtag = current ? `"${sha256Hex(current)}"` : null;
      if (currentEtag !== ifMatch) return { ok: false };
      const copy = Buffer.from(bytes);
      backing.set(key, copy);
      return { ok: true, etag: `"${sha256Hex(copy)}"` };
    },
    async head(key, { authorization } = {}) {
      calls.push({ op: "head", auth: !!authorization });
      const b = backing.get(key);
      return b ? { size: b.length, etag: `"${sha256Hex(b)}"` } : null;
    },
    async get(key, { authorization } = {}) { calls.push({ op: "get", auth: !!authorization }); const b = backing.get(key); return b ? Buffer.from(b) : null; },
  };
  const store = createPeerNodeStore({ transport, peerId: "peer-node-1", authHeader: "Bearer test-peer-token" });
  seedLedger(path);
  const m = await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  assert.equal(m.readBackVerified, true);
  rmSync(path, { force: true });
  const r = await runBootRecovery({
    ledgerPath: path, store, key: KEY,
    expectedWriterWorkerId: "checkpoint", expectedFencingEpoch: 0, verifyWriterAuthority: async () => true,
  });
  assert.equal(r.action, "restore-checkpoint");
  assert.equal(probeLocalLedger(path), "valid");
  assert.ok(calls.length >= 4 && calls.every((c) => c.auth === true), "every peer call must be authenticated");
});


test("boot recovery rejects checkpoint writer identity and fencing epoch mismatches", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  const m = await runCheckpoint({
    ledgerPath: path, store, key: KEY, now: T,
    snapshotId: "snap-fenced-1", writerWorkerId: "worker-primary", fencingEpoch: 7,
  });
  assert.equal(m.snapshotId, "snap-fenced-1");
  assert.equal(m.writerWorkerId, "worker-primary");
  assert.equal(m.fencingEpoch, 7);
  rmSync(path, { force: true });
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY, expectedWriterWorkerId: "worker-old", expectedFencingEpoch: 7, verifyWriterAuthority: async () => true }),
    (e) => e instanceof CheckpointError && e.code === "checkpoint-writer-mismatch",
  );
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY, expectedWriterWorkerId: "worker-primary", expectedFencingEpoch: 8, verifyWriterAuthority: async () => true }),
    (e) => e instanceof CheckpointError && e.code === "checkpoint-epoch-mismatch",
  );
  assert.equal(existsSync(path), false, "mismatched checkpoint must never publish a ledger");
  const restored = await runBootRecovery({
    ledgerPath: path, store, key: KEY,
    expectedWriterWorkerId: "worker-primary", expectedFencingEpoch: 7,
    verifyWriterAuthority: async () => true,
  });
  assert.equal(restored.action, "restore-checkpoint");
  assert.equal(restored.snapshotId, "snap-fenced-1");
  assert.equal(restored.writerWorkerId, "worker-primary");
  assert.equal(restored.fencingEpoch, 7);
});


test("boot recovery refuses a checkpoint when independent fencing authority is absent", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T, writerWorkerId: "worker-primary", fencingEpoch: 12 });
  rmSync(path, { force: true });
  await assert.rejects(
    runBootRecovery({ ledgerPath: path, store, key: KEY }),
    (e) => e instanceof CheckpointError && e.code === "fencing-authority-required",
  );
  assert.equal(existsSync(path), false);
});

test("checkpoint manifest read-back rejects changed fencing metadata", async (t) => {
  const path = tmpLedger(t);
  seedLedger(path);
  const store = new MemoryStore();
  const originalCas = store.compareAndSwapObject.bind(store);
  store.compareAndSwapObject = async (key, bytes, expectedEtag) => {
    let value = Buffer.from(bytes);
    if (key === CHECKPOINT_MANIFEST_KEY) {
      const parsed = JSON.parse(value.toString("utf8"));
      parsed.fencingEpoch = 99;
      value = Buffer.from(JSON.stringify(parsed));
    }
    return originalCas(key, value, expectedEtag);
  };
  await assert.rejects(
    runCheckpoint({ ledgerPath: path, store, key: KEY, now: T, writerWorkerId: "worker-a", fencingEpoch: 4 }),
    (e) => e instanceof CheckpointError && e.code === "manifest-readback-mismatch",
  );
});

test("checkpoint refuses to overwrite a manifest from a higher fencing epoch", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({ ledgerPath: path, store, key: KEY, now: T, writerWorkerId: "worker-new", fencingEpoch: 9 });
  await assert.rejects(
    runCheckpoint({ ledgerPath: path, store, key: KEY, now: T + 1, writerWorkerId: "worker-old", fencingEpoch: 8 }),
    (e) => e instanceof CheckpointError && e.code === "manifest-stale-writer",
  );
});

test("runCheckpoint refuses to publish latest when the independent writer lease changed", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await assert.rejects(
    runCheckpoint({
      ledgerPath: path, store, key: KEY, now: T,
      writerWorkerId: "worker-a", fencingEpoch: 4,
      verifyWriterAuthority: async () => false,
    }),
    (e) => e instanceof CheckpointError && e.code === "writer-authority-changed",
  );
  assert.equal(store.map.has(CHECKPOINT_MANIFEST_KEY), false);
});

test("checkpoint restore revalidates the live writer lease before publishing the local ledger", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  await runCheckpoint({
    ledgerPath: path, store, key: KEY, now: T,
    writerWorkerId: "worker-primary", fencingEpoch: 7,
  });
  rmSync(path, { force: true });
  await assert.rejects(
    runBootRecovery({
      ledgerPath: path, store, key: KEY,
      expectedWriterWorkerId: "worker-primary", expectedFencingEpoch: 7,
      verifyWriterAuthority: async () => false,
    }),
    (e) => e instanceof CheckpointError && e.code === "writer-authority-changed",
  );
  assert.equal(existsSync(path), false, "a lease change during restore must not publish the local ledger");
});

test("runCheckpoint refuses a missing/corrupt local ledger", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  await assert.rejects(
    runCheckpoint({ ledgerPath: path, store, key: KEY, now: T }),
    (e) => e instanceof CheckpointError && e.code === "local-ledger-not-valid",
  );
  writeFileSync(path, "junk");
  await assert.rejects(runCheckpoint({ ledgerPath: path, store, key: KEY, now: T }), CheckpointError);
  assert.equal(store.map.size, 0);
});

test("render.yaml blueprint stays free-plan, checkpoint-first, pinned binary", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const yaml = readFileSync(join(root, "render.yaml"), "utf8");
  assert.match(yaml, /plan:\s*free\b/);
  assert.match(yaml, /autoDeploy:\s*false/);
  assert.match(yaml, /healthCheckPath:\s*\/livez/);
  assert.ok(yaml.includes("checkpoint-boot"), "start must run boot recovery before serve");
  assert.ok(yaml.includes("--origin-auth-token-env COORD_INGRESS_TOKEN"), "Render must use the canonical ingress-token flag");
  assert.ok(yaml.includes("opencode-linux-x64.tar.gz"), "build must fetch the pinned linux-x64 asset");
  assert.ok(yaml.includes("df2551f1e95cb7f2a2582643303693faf09d0cda16689d5f9f7b1ff380bdd170"), "build must pin the v2.6.4 sha256");
  assert.ok(!/plan:\s*(starter|standard|pro|professional)/.test(yaml), "blueprint must not drift to a paid plan");
  assert.ok(yaml.includes("sync: false"), "secrets must be dashboard-supplied, never inline values");
});

test("runBestEffortCheckpoint succeeds and reports manifest identity", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  const r = await runBestEffortCheckpoint({ ledgerPath: path, store, key: KEY, now: T, timeoutMs: 5000 });
  assert.equal(r.ok, true);
  assert.equal(r.readBackVerified, true);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
  assert.ok(Number.isInteger(r.size) && r.size > 0);
});

test("runBestEffortCheckpoint times out instead of hanging on a dead peer", async (t) => {
  const path = tmpLedger(t);
  seedLedger(path);
  const hangingStore = {
    async headObject() { return null; },
    async putObject() { return new Promise(() => {}); },
    async getObject() { return new Promise(() => {}); },
    async compareAndSwapObject() { return new Promise(() => {}); },
  };
  const started = Date.now();
  const r = await runBestEffortCheckpoint({ ledgerPath: path, store: hangingStore, key: KEY, now: T, timeoutMs: 60 });
  assert.deepEqual(r, { ok: false, reason: "checkpoint-timeout" });
  assert.ok(Date.now() - started < 5000, "must return promptly at the budget");
});

test("runBestEffortCheckpoint never throws: refusal codes surface as reasons", async (t) => {
  const path = tmpLedger(t); // missing ledger
  const store = new MemoryStore();
  const r = await runBestEffortCheckpoint({ ledgerPath: path, store, key: KEY, now: T });
  assert.deepEqual(r, { ok: false, reason: "local-ledger-not-valid" });
  const bad = await runBestEffortCheckpoint({ ledgerPath: path, store: null, key: KEY, now: T });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "checkpoint-failed");
});

test("runBestEffortCheckpoint falls back to default budget on invalid timeoutMs", async (t) => {
  const path = tmpLedger(t);
  const store = new MemoryStore();
  seedLedger(path);
  for (const timeoutMs of [Number.NaN, -1, 0, "x"]) {
    const r = await runBestEffortCheckpoint({ ledgerPath: path, store, key: KEY, now: T, timeoutMs });
    assert.equal(r.ok, true, `timeoutMs=${String(timeoutMs)}`);
  }
});

test("runBootRecovery verifies live D1 and peer authority before keeping a valid local ledger", async (t) => {
  const path = tmpLedger(t);
  seedLedger(path);
  const base = new MemoryStore();
  const calls = [];
  const store = {
    supportsFencingAuthority: true,
    putObject: base.putObject.bind(base),
    getObject: base.getObject.bind(base),
    headObject: base.headObject.bind(base),
    compareAndSwapObject: base.compareAndSwapObject.bind(base),
    async getAuthority() { calls.push("peer-authority"); return { writerWorkerId: "writer-a", fencingEpoch: 4 }; },
    async getCheckpointManifest() { return null; },
    async advanceAuthority() { return { ok: true }; },
    async publishCheckpointManifest() { return { ok: true }; },
  };
  const ok = await runBootRecovery({
    ledgerPath: path, store, key: KEY, requirePeerAuthority: true,
    expectedWriterWorkerId: "writer-a", expectedFencingEpoch: 4,
    verifyWriterAuthority: async () => { calls.push("d1-authority"); return true; },
  });
  assert.equal(ok.action, "keep-local");
  assert.deepEqual(calls, ["peer-authority", "d1-authority"]);
  await assert.rejects(runBootRecovery({
    ledgerPath: path, store, key: KEY, requirePeerAuthority: true,
    expectedWriterWorkerId: "writer-a", expectedFencingEpoch: 4,
    verifyWriterAuthority: async () => false,
  }), (e) => e instanceof CheckpointError && e.code === "writer-authority-changed");
});

test("runBestEffortCheckpoint timeout returns promptly without aborting a caller-owned signal", async (t) => {
  const path = tmpLedger(t);
  seedLedger(path);
  const external = new AbortController();
  const hangingStore = {
    async headObject() { return null; },
    async putObject() { return new Promise(() => {}); },
    async getObject() { return null; },
    async compareAndSwapObject() { return { ok: false }; },
  };
  const result = await runBestEffortCheckpoint({
    ledgerPath: path, store: hangingStore, key: KEY, timeoutMs: 50, signal: external.signal,
  });
  assert.deepEqual(result, { ok: false, reason: "checkpoint-timeout" });
  assert.equal(external.signal.aborted, false);
});
