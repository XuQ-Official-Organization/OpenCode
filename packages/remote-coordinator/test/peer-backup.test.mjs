import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { backupToPeer, restoreFromPeer, createPeerRecoverySnapshotAdapter } from "../src/adapters/backup-remote.mjs";

function identity(id, suffix) {
  return {
    id, account: `account-${suffix}`, region: `region-${suffix}`,
    hostId: `host-${suffix}`, networkPath: `network-${suffix}`,
    storageSystem: `storage-${suffix}`, controlPlane: `control-${suffix}`,
    upstreamDependencies: [`upstream-${suffix}`],
  };
}
function makeDb(path, value) {
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE IF NOT EXISTS state (value TEXT NOT NULL)");
  db.prepare("INSERT INTO state(value) VALUES (?)").run(value);
  db.close();
}
function memoryPeer(peerId) {
  const objects = new Map();
  return {
    authenticated: true, peerId,
    async putObject(key, bytes) { objects.set(key, Buffer.from(bytes)); },
    async headObject(key) { const b = objects.get(key); return b ? { size: b.length } : null; },
    async getObject(key) { const b = objects.get(key); return b ? Buffer.from(b) : null; },
    objects,
  };
}

test("peer backup transfers ciphertext only, proves independent domains, and restores atomically", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-backup-"));
  try {
    const source = join(dir, "source.sqlite"), target = join(dir, "restored.sqlite");
    makeDb(source, "session-state-secret");
    const key = randomBytes(32), localNode = identity("node-local", "local"), peerNode = identity("node-peer", "peer"), peer = memoryPeer(peerNode.id);
    const manifest = await backupToPeer({
      sourceDbPath: source, workDir: join(dir, "backups"), key, peer, localNode, peerNode,
      snapshotId: "snapshot-001", writerWorkerId: "worker-1", fencingEpoch: 7, now: 1000,
    });
    assert.equal(manifest.remoteVerified, false);
    assert.equal(manifest.transportReadbackVerified, true);
    assert.equal(manifest.peerId, peerNode.id);
    assert.equal(existsSync(join(dir, "backups", "snapshot-001.peer.enc.json")), true);
    const remote = peer.objects.get(manifest.objectKey);
    assert.ok(remote);
    assert.equal(remote.includes(Buffer.from("session-state-secret")), false);
    const restored = await restoreFromPeer({ peer, localNode, peerNode, manifest, key, targetDbPath: target });
    assert.equal(restored.restoreVerified, true);
    const db = new DatabaseSync(target, { readOnly: true });
    try { assert.equal(db.prepare("SELECT value FROM state").get().value, "session-state-secret"); }
    finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("peer backup refuses missing authentication and shared failure domains before transfer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-refuse-"));
  try {
    const source = join(dir, "source.sqlite"); makeDb(source, "safe");
    const localNode = identity("node-a", "same"), sameDomain = identity("node-b", "same"), peer = memoryPeer(sameDomain.id);
    let calls = 0;
    const counted = { ...peer, async putObject(...args) { calls++; return peer.putObject(...args); } };
    const args = {
      sourceDbPath: source, workDir: join(dir, "backups"), key: randomBytes(32), peer: counted,
      localNode, peerNode: sameDomain, snapshotId: "snapshot-002", writerWorkerId: "worker-1", fencingEpoch: 1, now: 1000,
    };
    await assert.rejects(() => backupToPeer(args), /failure domains are not proven independent/);
    await assert.rejects(() => backupToPeer({ ...args, peer: { ...counted, authenticated: false, peerId: "node-c" }, peerNode: identity("node-c", "other") }), /authenticated transport/);
    assert.equal(calls, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("peer restore rejects tampered ciphertext and leaves destination absent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-tamper-"));
  try {
    const source = join(dir, "source.sqlite"), target = join(dir, "restored.sqlite");
    makeDb(source, "untampered");
    const key = randomBytes(32), localNode = identity("node-local", "local"), peerNode = identity("node-peer", "peer"), peer = memoryPeer(peerNode.id);
    const manifest = await backupToPeer({
      sourceDbPath: source, workDir: join(dir, "backups"), key, peer, localNode, peerNode,
      snapshotId: "snapshot-003", writerWorkerId: "worker-1", fencingEpoch: 2, now: 1000,
    });
    peer.objects.set(manifest.objectKey, Buffer.from('{"iv":"AA==","tag":"AA==","ciphertext":"AA=="}'));
    await assert.rejects(() => restoreFromPeer({ peer, localNode, peerNode, manifest, key, targetDbPath: target }));
    assert.equal(existsSync(target), false);
    assert.equal(existsSync(`${target}.restore.tmp`), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("peer recovery adapter emits federation evidence only after durable proof and real restore verification", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-federation-"));
  try {
    const source = join(dir, "source.sqlite");
    makeDb(source, "federation-state");
    const key = randomBytes(32);
    const localNode = identity("provider-source", "source");
    const peerNode = identity("provider-recovery", "recovery");
    const peer = memoryPeer(peerNode.id);
    const adapter = createPeerRecoverySnapshotAdapter({
      sourceDbPath: source,
      workDir: join(dir, "backups"),
      key,
      peer,
      localNode,
      peerNode,
      writerWorkerId: "worker-source",
      now: () => 2000,
      verifyDurability: async () => ({
        providerId: peerNode.id,
        volumeId: "railway-volume-verified",
        persistent: true,
        survivedRestart: true,
        verifiedAt: 1500,
      }),
    });
    const evidence = await adapter.snapshot({
      sourceProviderId: localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 9,
      snapshotId: "federation-ckpt-9",
    });
    assert.deepEqual({
      ok: evidence.ok,
      sourceProviderId: evidence.sourceProviderId,
      targetProviderId: evidence.targetProviderId,
      sourceEpoch: evidence.sourceEpoch,
      snapshotId: evidence.snapshotId,
      encrypted: evidence.encrypted,
      durable: evidence.durable,
      readBackVerified: evidence.readBackVerified,
      restoreVerified: evidence.restoreVerified,
    }, {
      ok: true,
      sourceProviderId: localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 9,
      snapshotId: "federation-ckpt-9",
      encrypted: true,
      durable: true,
      readBackVerified: true,
      restoreVerified: true,
    });
    assert.match(evidence.sha256, /^[a-f0-9]{64}$/);
    assert.equal(evidence.durabilityProof.volumeId, "railway-volume-verified");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("peer recovery adapter refuses missing or stale persistent-volume restart proof", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-federation-refuse-"));
  try {
    const source = join(dir, "source.sqlite");
    makeDb(source, "state");
    const peerNode = identity("provider-recovery", "recovery");
    const base = {
      sourceDbPath: source,
      workDir: join(dir, "backups"),
      key: randomBytes(32),
      peer: memoryPeer(peerNode.id),
      localNode: identity("provider-source", "source"),
      peerNode,
      writerWorkerId: "worker-source",
      now: () => 1_000_000_000,
    };
    const missing = createPeerRecoverySnapshotAdapter({ ...base, verifyDurability: async () => null });
    await assert.rejects(() => missing.snapshot({
      sourceProviderId: base.localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 1,
      snapshotId: "missing-proof",
    }), /persistent-volume restart proof/);
    const stale = createPeerRecoverySnapshotAdapter({
      ...base,
      verifyDurability: async () => ({
        providerId: peerNode.id,
        volumeId: "old-volume",
        persistent: true,
        survivedRestart: true,
        verifiedAt: 1,
      }),
    });
    await assert.rejects(() => stale.snapshot({
      sourceProviderId: base.localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 1,
      snapshotId: "stale-proof",
    }), /persistent-volume restart proof/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("peer recovery adapter rejects traversal snapshot IDs before cleanup can touch outside files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-federation-path-"));
  try {
    const source = join(dir, "source.sqlite");
    const workDir = join(dir, "backups");
    const sentinel = join(dir, "sentinel.txt");
    makeDb(source, "path-safety");
    writeFileSync(sentinel, "preserve-this-file");
    const peerNode = identity("provider-recovery", "recovery");
    const localNode = identity("provider-source", "source");
    const adapter = createPeerRecoverySnapshotAdapter({
      sourceDbPath: source,
      workDir,
      key: randomBytes(32),
      peer: memoryPeer(peerNode.id),
      localNode,
      peerNode,
      writerWorkerId: "worker-source",
      verifyDurability: async () => {
        throw new Error("durability check must not run for an invalid snapshot ID");
      },
    });
    await assert.rejects(() => adapter.snapshot({
      sourceProviderId: localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 1,
      snapshotId: "../sentinel.txt",
    }), /safe single path segment/);
    assert.equal(readFileSync(sentinel, "utf8"), "preserve-this-file");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("peer recovery adapter rejects invalid source epochs before creating backup paths", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-federation-epoch-"));
  try {
    const source = join(dir, "source.sqlite");
    makeDb(source, "epoch-safety");
    const peerNode = identity("provider-recovery", "recovery");
    const localNode = identity("provider-source", "source");
    const adapter = createPeerRecoverySnapshotAdapter({
      sourceDbPath: source,
      workDir: join(dir, "backups"),
      key: randomBytes(32),
      peer: memoryPeer(peerNode.id),
      localNode,
      peerNode,
      writerWorkerId: "worker-source",
      verifyDurability: async () => null,
    });
    await assert.rejects(() => adapter.snapshot({
      sourceProviderId: localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: -1,
      snapshotId: "invalid-epoch",
    }), /sourceEpoch must be a non-negative safe integer/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("peer recovery adapter never overwrites or removes a pre-existing deterministic staging path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-federation-collision-"));
  try {
    const source = join(dir, "source.sqlite");
    const workDir = join(dir, "backups");
    const snapshotId = "collision-check";
    makeDb(source, "collision-safety");
    const peerNode = identity("provider-recovery", "recovery");
    const localNode = identity("provider-source", "source");
    const existing = join(workDir, `${snapshotId}.peer.enc.json`);
    const marker = "pre-existing-staging-content";
    await import("node:fs").then(({ mkdirSync }) => mkdirSync(workDir, { recursive: true }));
    writeFileSync(existing, marker);
    const adapter = createPeerRecoverySnapshotAdapter({
      sourceDbPath: source,
      workDir,
      key: randomBytes(32),
      peer: memoryPeer(peerNode.id),
      localNode,
      peerNode,
      writerWorkerId: "worker-source",
      now: () => 2000,
      verifyDurability: async () => ({
        providerId: peerNode.id,
        volumeId: "volume-collision-test",
        persistent: true,
        survivedRestart: true,
        verifiedAt: 1500,
      }),
    });
    const result = await adapter.snapshot({
      sourceProviderId: localNode.id,
      targetProviderId: peerNode.id,
      sourceEpoch: 2,
      snapshotId,
    });
    assert.equal(result.ok, true);
    assert.equal(readFileSync(existing, "utf8"), marker);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
