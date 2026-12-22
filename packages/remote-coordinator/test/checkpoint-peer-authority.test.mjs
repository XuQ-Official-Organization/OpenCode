import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Ledger } from "../src/ledger.mjs";
import { probeLocalLedger, runCheckpoint, runBootRecovery, CheckpointError } from "../src/checkpoint.mjs";
import { createPeerNodeServer, createHttpPeerTransport } from "../src/adapters/peer-node-server.mjs";
import { createPeerNodeStore, PeerBackupError } from "../src/adapters/backup-peer.mjs";

const TOKEN = "checkpoint-peer-authority-token-0123456789-ABCDEFGH";
const KEY = randomBytes(32);
const T = 1_700_000_900_000;

function removeLedger(path) {
  rmSync(path, { force: true });
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
}

function seedLedger(path) {
  const ledger = new Ledger(path);
  ledger.createTask({
    taskId: "authority-task",
    idempotencyKey: "authority-task-key",
    repoOwner: "owner",
    repoName: "repo",
    branch: "main",
    baseCommit: "abc",
    operation: "edit_file",
  }, T);
  ledger.close();
}

test("checkpoint and boot recovery use peer authority transaction across writer takeover and crash window", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "checkpoint-peer-authority-"));
  const local = mkdtempSync(join(tmpdir(), "checkpoint-local-authority-"));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(local, { recursive: true, force: true });
  });
  const dbPath = join(local, "ledger.db");
  seedLedger(dbPath);

  let d1Authority = { writerWorkerId: "writer-a", fencingEpoch: 4 };
  const peer = createPeerNodeServer({
    directory: root,
    token: TOKEN,
    authorityVerifier: async ({ writerWorkerId, fencingEpoch }) =>
      writerWorkerId === d1Authority.writerWorkerId && fencingEpoch === d1Authority.fencingEpoch,
  });
  const bound = await peer.listen({ port: 0 });
  t.after(() => peer.close());
  const transport = createHttpPeerTransport({ baseUrl: `http://127.0.0.1:${bound.port}` });
  const store = createPeerNodeStore({
    transport,
    peerId: "checkpoint-peer",
    authHeader: `Bearer ${TOKEN}`,
  });

  const verify = (writerWorkerId, fencingEpoch) => async () =>
    d1Authority.writerWorkerId === writerWorkerId && d1Authority.fencingEpoch === fencingEpoch;

  const first = await runCheckpoint({
    ledgerPath: dbPath, store, key: KEY, now: T,
    writerWorkerId: "writer-a", fencingEpoch: 4,
    verifyWriterAuthority: verify("writer-a", 4),
    requirePeerAuthority: true,
  });
  assert.equal(first.readBackVerified, true);
  assert.deepEqual(await store.getAuthority(), {
    writerWorkerId: "writer-a", fencingEpoch: 4, advancedAt: T,
  });
  assert.equal((await store.getCheckpointManifest()).manifest.writerWorkerId, "writer-a");

  // A new D1 writer can restore the prior valid snapshot as a data baseline.
  // It cannot execute until it advances peer authority and publishes a new
  // checkpoint at its own D1 epoch.
  removeLedger(dbPath);
  d1Authority = { writerWorkerId: "writer-b", fencingEpoch: 5 };
  const takeoverBoot = await runBootRecovery({
    ledgerPath: dbPath, store, key: KEY,
    expectedWriterWorkerId: "writer-b", expectedFencingEpoch: 5,
    verifyWriterAuthority: verify("writer-b", 5),
    requirePeerAuthority: true,
  });
  assert.equal(takeoverBoot.action, "restore-checkpoint");
  assert.equal(takeoverBoot.writerWorkerId, "writer-a");
  assert.equal(takeoverBoot.fencingEpoch, 4);
  assert.equal(takeoverBoot.manifestSource, "peer-control");
  assert.equal(probeLocalLedger(dbPath), "valid");

  const takeoverCheckpoint = await runCheckpoint({
    ledgerPath: dbPath, store, key: KEY, now: T + 1,
    writerWorkerId: "writer-b", fencingEpoch: 5,
    verifyWriterAuthority: verify("writer-b", 5),
    requirePeerAuthority: true,
  });
  assert.equal(takeoverCheckpoint.readBackVerified, true);
  assert.deepEqual(await store.getAuthority(), {
    writerWorkerId: "writer-b", fencingEpoch: 5, advancedAt: T + 1,
  });
  assert.equal((await store.getCheckpointManifest()).manifest.writerWorkerId, "writer-b");

  // Simulate a crash after peer watermark advancement but before the new
  // manifest is published. The previous manifest remains a safe restore
  // baseline because its epoch is lower than the durable peer watermark.
  d1Authority = { writerWorkerId: "writer-c", fencingEpoch: 6 };
  await store.advanceAuthority({ writerWorkerId: "writer-c", fencingEpoch: 6, now: T + 2 });
  removeLedger(dbPath);
  const crashWindowBoot = await runBootRecovery({
    ledgerPath: dbPath, store, key: KEY,
    expectedWriterWorkerId: "writer-c", expectedFencingEpoch: 6,
    verifyWriterAuthority: verify("writer-c", 6),
    requirePeerAuthority: true,
  });
  assert.equal(crashWindowBoot.action, "restore-checkpoint");
  assert.equal(crashWindowBoot.writerWorkerId, "writer-b");
  assert.equal(crashWindowBoot.fencingEpoch, 5);

  const finalCheckpoint = await runCheckpoint({
    ledgerPath: dbPath, store, key: KEY, now: T + 3,
    writerWorkerId: "writer-c", fencingEpoch: 6,
    verifyWriterAuthority: verify("writer-c", 6),
    requirePeerAuthority: true,
  });
  assert.equal(finalCheckpoint.readBackVerified, true);
  assert.equal((await store.getCheckpointManifest()).manifest.writerWorkerId, "writer-c");
  assert.equal((await store.getCheckpointManifest()).manifest.fencingEpoch, 6);

  await assert.rejects(
    store.advanceAuthority({ writerWorkerId: "writer-b", fencingEpoch: 5, now: T + 4 }),
    (error) => error instanceof PeerBackupError && error.status === 403,
  );
  await assert.rejects(
    store.publishCheckpointManifest({
      ...((await store.getCheckpointManifest()).manifest),
      writerWorkerId: "writer-b",
      fencingEpoch: 5,
      snapshotId: "stale-writer",
      objectKey: "checkpoints/snapshots/stale-writer.enc.json",
    }, (await store.getCheckpointManifest()).etag),
    (error) => error instanceof PeerBackupError && error.status === 403,
  );

  removeLedger(dbPath);
  d1Authority = { writerWorkerId: "writer-b", fencingEpoch: 5 };
  await assert.rejects(
    runBootRecovery({
      ledgerPath: dbPath, store, key: KEY,
      expectedWriterWorkerId: "writer-b", expectedFencingEpoch: 5,
      verifyWriterAuthority: verify("writer-b", 5),
      requirePeerAuthority: true,
    }),
    (error) => error instanceof CheckpointError && error.code === "peer-authority-d1-mismatch",
  );
  assert.equal(probeLocalLedger(dbPath), "missing");
});

test("production checkpoint mode refuses object-only peer transports", async (t) => {
  const local = mkdtempSync(join(tmpdir(), "checkpoint-peer-required-"));
  t.after(() => rmSync(local, { recursive: true, force: true }));
  const dbPath = join(local, "ledger.db");
  seedLedger(dbPath);
  const objectOnlyStore = {
    async putObject() {},
    async getObject() { return null; },
    async headObject() { return null; },
    async compareAndSwapObject() { return { ok: true, etag: `"${"a".repeat(64)}"` }; },
  };
  await assert.rejects(
    runCheckpoint({
      ledgerPath: dbPath, store: objectOnlyStore, key: KEY,
      requirePeerAuthority: true,
    }),
    (error) => error instanceof CheckpointError && error.code === "peer-authority-unavailable",
  );
});
