// §3.3 peer-node store factory tests: createPeerNodeStore builds the
// authenticated peer object backupToPeer/restoreFromPeer require, over an
// injected authenticated transport. LEVEL 2 doubles only — no real network
// peer is claimed until qualified G2 nodes exist.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { backupToPeer, restoreFromPeer } from "../src/adapters/backup-remote.mjs";
import { createPeerNodeStore, PeerBackupError } from "../src/adapters/backup-peer.mjs";

const AUTH = "Bearer peertok";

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
// Authenticated transport double: every call must present the expected
// Authorization header or it fails with status 401, like a real peer
// ingress would. Records calls so tests can assert auth was presented.
function fakePeerTransport(expectedAuth) {
  const store = new Map();
  const calls = [];
  const check = (op, opts) => {
    calls.push({ op, authorization: opts && opts.authorization });
    if (!opts || opts.authorization !== expectedAuth) {
      const e = new Error("unauthorized");
      e.status = 401;
      throw e;
    }
  };
  return {
    store,
    calls,
    async put(key, bytes, opts) { check("put", opts); store.set(key, Buffer.from(bytes)); return { size: bytes.length }; },
    async head(key, opts) { check("head", opts); return store.has(key) ? { size: store.get(key).length } : null; },
    async get(key, opts) { check("get", opts); return store.has(key) ? Buffer.from(store.get(key)) : null; },
  };
}

test("peer store factory: authenticated ciphertext roundtrip through backupToPeer/restoreFromPeer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-store-"));
  try {
    const source = join(dir, "source.sqlite"), target = join(dir, "restored.sqlite");
    makeDb(source, "session-state-secret");
    const key = randomBytes(32);
    const localNode = identity("node-local", "local"), peerNode = identity("node-peer", "peer");
    const transport = fakePeerTransport(AUTH);
    const peer = createPeerNodeStore({ transport, peerId: peerNode.id, authHeader: AUTH });
    assert.equal(peer.authenticated, true);
    assert.equal(peer.peerId, peerNode.id);
    assert.equal(Object.isFrozen(peer), true);

    const manifest = await backupToPeer({
      sourceDbPath: source, workDir: join(dir, "backups"), key, peer, localNode, peerNode,
      snapshotId: "snapshot-001", writerWorkerId: "worker-1", fencingEpoch: 7, now: 1000,
    });
    assert.equal(manifest.remoteVerified, false);
    assert.equal(manifest.transportReadbackVerified, true);
    assert.equal(manifest.peerId, peerNode.id);
    // Ciphertext only, under this peer's namespace; plaintext never crosses.
    const stored = transport.store.get("peer/node-peer/backups/snapshot-001.enc.json");
    assert.ok(stored);
    assert.equal(stored.includes(Buffer.from("session-state-secret")), false);
    assert.equal(stored.includes(key), false);
    // Every transport call presented the authorization header.
    assert.ok(transport.calls.length >= 3);
    assert.ok(transport.calls.every((c) => c.authorization === AUTH));

    const restored = await restoreFromPeer({ peer, localNode, peerNode, manifest, key, targetDbPath: target });
    assert.equal(restored.restoreVerified, true);
    const db = new DatabaseSync(target, { readOnly: true });
    try { assert.equal(db.prepare("SELECT value FROM state").get().value, "session-state-secret"); }
    finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("peer store factory construction fails closed without transport, safe peerId, or authHeader", () => {
  const transport = fakePeerTransport(AUTH);
  assert.throws(() => createPeerNodeStore(), TypeError);
  assert.throws(() => createPeerNodeStore({ peerId: "node-peer", authHeader: AUTH }), TypeError);
  assert.throws(() => createPeerNodeStore({ transport: { put: async () => {}, head: async () => {} }, peerId: "node-peer", authHeader: AUTH }), TypeError);
  assert.throws(() => createPeerNodeStore({ transport, peerId: "node-peer" }), TypeError);
  assert.throws(() => createPeerNodeStore({ transport, peerId: "node-peer", authHeader: "   " }), TypeError);
  assert.throws(() => createPeerNodeStore({ transport, peerId: "node-peer", authHeader: "Bearer x\nInjected: y" }), TypeError);
  for (const bad of ["../x", "a/b", "", "a..b", 42, null]) {
    assert.throws(() => createPeerNodeStore({ transport, peerId: bad, authHeader: AUTH }), TypeError, `peerId=${String(bad)}`);
  }
});

test("peer backup with wrong credentials is refused as PeerBackupError and stores nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-store-"));
  try {
    const source = join(dir, "source.sqlite");
    makeDb(source, "safe");
    const localNode = identity("node-local", "local"), peerNode = identity("node-peer", "peer");
    const transport = fakePeerTransport(AUTH);
    const peer = createPeerNodeStore({ transport, peerId: peerNode.id, authHeader: "Bearer wrongtok" });
    await assert.rejects(
      () => backupToPeer({
        sourceDbPath: source, workDir: join(dir, "backups"), key: randomBytes(32), peer, localNode, peerNode,
        snapshotId: "snapshot-002", writerWorkerId: "worker-1", fencingEpoch: 1, now: 1000,
      }),
      (e) => {
        assert.ok(e instanceof PeerBackupError);
        assert.equal(e.status, 401);
        assert.equal(e.message.includes("wrongtok"), false);
        return true;
      },
    );
    assert.equal(transport.store.size, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("peer restore through factory store refuses tampered ciphertext; destination absent", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opencode-peer-store-"));
  try {
    const source = join(dir, "source.sqlite"), target = join(dir, "restored.sqlite");
    makeDb(source, "untampered");
    const key = randomBytes(32);
    const localNode = identity("node-local", "local"), peerNode = identity("node-peer", "peer");
    const transport = fakePeerTransport(AUTH);
    const peer = createPeerNodeStore({ transport, peerId: peerNode.id, authHeader: AUTH });
    const manifest = await backupToPeer({
      sourceDbPath: source, workDir: join(dir, "backups"), key, peer, localNode, peerNode,
      snapshotId: "snapshot-003", writerWorkerId: "worker-1", fencingEpoch: 2, now: 1000,
    });
    const namespacedKey = "peer/node-peer/backups/snapshot-003.enc.json";
    const tampered = Buffer.from(transport.store.get(namespacedKey));
    tampered[tampered.length - 1] ^= 1;
    transport.store.set(namespacedKey, tampered);
    await assert.rejects(() => restoreFromPeer({ peer, localNode, peerNode, manifest, key, targetDbPath: target }));
    assert.equal(existsSync(target), false);
    assert.equal(existsSync(`${target}.restore.tmp`), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
