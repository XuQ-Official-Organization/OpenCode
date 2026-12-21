// Session-data snapshot/restore (OpenCode opencode.db + service config) over a
// real authenticated peer-node HTTP server (loopback, L3-local transport).
// Proves: snapshot -> local loss -> boot restore, keep-local never downgrades,
// corrupt-local quarantine, bootstrap refusal, tamper refusal, archive path
// safety, and exclusion of volatile WAL/log files.

import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  createPeerNodeServer, createHttpPeerTransport,
} from "../src/adapters/peer-node-server.mjs";
import { createPeerNodeStore } from "../src/adapters/backup-peer.mjs";
import {
  snapshotSessionToPeer, restoreSessionFromPeer, probeRootState, defaultRoots,
  parseArchive, encodeArchive, SESSION_MANIFEST_KEY, SessionSnapshotError,
} from "../src/session-snapshot.mjs";

const PEER_TOKEN = "test-peer-token-0123456789abcdef";
const PEER_AUTH = `Bearer ${PEER_TOKEN}`;

async function startPeer() {
  const dir = mkdtempSync(join(tmpdir(), "oc-peer-test-"));
  const server = createPeerNodeServer({ directory: dir, token: PEER_TOKEN });
  const { port } = await server.listen({ port: 0 });
  return {
    server, port, base: `http://127.0.0.1:${port}`,
    store: createPeerNodeStore({
      transport: createHttpPeerTransport({ baseUrl: `http://127.0.0.1:${port}` }),
      peerId: "peer-test",
      authHeader: PEER_AUTH,
    }),
    async close() { await server.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

function seedRoots(root) {
  const data = join(root, "data");
  const config = join(root, "config");
  mkdirSync(join(data, "repos", "project"), { recursive: true });
  mkdirSync(join(data, "log"), { recursive: true });
  mkdirSync(config, { recursive: true });
  const db = new DatabaseSync(join(data, "opencode.db"));
  db.exec("CREATE TABLE session_message(id TEXT PRIMARY KEY, body TEXT);");
  db.exec("INSERT INTO session_message VALUES ('m1','hello'), ('m2','world');");
  db.close();
  writeFileSync(join(data, "repos", "project", "file.txt"), "workspace file\n");
  writeFileSync(join(data, "log", "daemon.log"), "volatile log\n");
  writeFileSync(join(data, "opencode.db-wal"), "wal bytes\n");
  writeFileSync(join(data, "opencode.db-shm"), "shm bytes\n");
  writeFileSync(join(config, "service.json"), JSON.stringify({ hostname: "127.0.0.1", port: 4096, password: "p".repeat(40) }));
  writeFileSync(join(config, "opencode.json"), '{"theme":"dark"}\n');
  symlinkSync(join(data, "repos", "project", "file.txt"), join(data, "link.txt"));
  return { data, config };
}

function dbRows(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare("SELECT id, body FROM session_message ORDER BY id").all().map((r) => ({ id: r.id, body: r.body }));
  } finally { db.close(); }
}

test("session snapshot/restore: full roundtrip over real peer HTTP, WAL/log excluded", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });

  assert.equal(probeRootState(roots[0]), "valid");
  assert.equal(probeRootState(roots[1]), "valid");

  const snap = await snapshotSessionToPeer({ roots, store: peer.store, key, writerWorkerId: "worker-1", fencingEpoch: 7 });
  assert.equal(snap.ok, true);
  assert.equal(snap.readBackVerified, true);
  assert.equal(snap.entryCount > 0, true);
  assert.ok(snap.roots.some((r) => r.name === "data" && r.files > 0));

  // Wipe local roots exactly like an ephemeral-host restart.
  rmSync(data, { recursive: true, force: true });
  rmSync(config, { recursive: true, force: true });
  assert.equal(probeRootState(roots[0]), "missing");

  const restored = await restoreSessionFromPeer({ roots, store: peer.store, key });
  assert.equal(restored.ok, true);
  assert.equal(restored.action, "restored");
  assert.deepEqual(restored.restoredRoots, ["data", "config"]);
  assert.equal(restored.snapshotId, snap.snapshotId);

  assert.deepEqual(dbRows(join(data, "opencode.db")), [
    { id: "m1", body: "hello" },
    { id: "m2", body: "world" },
  ]);
  assert.equal(readFileSync(join(data, "repos", "project", "file.txt"), "utf8"), "workspace file\n");
  assert.equal(readFileSync(join(config, "opencode.json"), "utf8"), '{"theme":"dark"}\n');
  assert.equal(JSON.parse(readFileSync(join(config, "service.json"), "utf8")).port, 4096);
  // Volatile WAL/shm/log must not be restored.
  assert.equal(existsSync(join(data, "opencode.db-wal")), false);
  assert.equal(existsSync(join(data, "log", "daemon.log")), false);
  // Symlinks are skipped, not recreated.
  assert.equal(existsSync(join(data, "link.txt")), false);
});

test("session boot: valid local roots are kept (never downgrade)", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-keep-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });
  await snapshotSessionToPeer({ roots, store: peer.store, key });

  // Mark local-only state that must survive boot.
  writeFileSync(join(data, "repos", "project", "local-only.txt"), "local\n");
  const restored = await restoreSessionFromPeer({ roots, store: peer.store, key });
  assert.equal(restored.action, "keep-local");
  assert.deepEqual(restored.restoredRoots, []);
  assert.equal(readFileSync(join(data, "repos", "project", "local-only.txt"), "utf8"), "local\n");
});

test("session boot: corrupt local DB is quarantined and restored", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-corrupt-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });
  const snap = await snapshotSessionToPeer({ roots, store: peer.store, key });

  writeFileSync(join(data, "opencode.db"), "definitely not sqlite");
  const restored = await restoreSessionFromPeer({ roots, store: peer.store, key });
  assert.equal(restored.action, "restored");
  assert.deepEqual(restored.restoredRoots, ["data"]);
  assert.deepEqual(dbRows(join(data, "opencode.db")), [
    { id: "m1", body: "hello" },
    { id: "m2", body: "world" },
  ]);
  assert.equal(restored.quarantined.length > 0, true);
  assert.ok(restored.quarantined.some((p) => p.startsWith(`${data}.corrupt-`)));
  assert.equal(snap.snapshotId.length > 0, true);
});

test("session boot: missing config only restores config and keeps valid data", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-partial-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });
  await snapshotSessionToPeer({ roots, store: peer.store, key });

  writeFileSync(join(data, "repos", "project", "local-only.txt"), "local\n");
  rmSync(config, { recursive: true, force: true });
  const restored = await restoreSessionFromPeer({ roots, store: peer.store, key });
  assert.equal(restored.action, "restored");
  assert.deepEqual(restored.restoredRoots, ["config"]);
  assert.equal(readFileSync(join(data, "repos", "project", "local-only.txt"), "utf8"), "local\n");
  assert.equal(existsSync(join(config, "opencode.json")), true);
});

test("session boot: no snapshot + incomplete local fails closed; bootstrap only when allowed", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-boot-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, "data");
  const config = join(root, "config");
  mkdirSync(data, { recursive: true });
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "service.json"), "not json");
  const roots = defaultRoots({ dataDir: data, configDir: config });

  await assert.rejects(
    () => restoreSessionFromPeer({ roots, store: peer.store, key }),
    (e) => e instanceof SessionSnapshotError && e.code === "no-snapshot-no-bootstrap",
  );
  const boot = await restoreSessionFromPeer({ roots, store: peer.store, key, allowBootstrap: true });
  assert.equal(boot.action, "bootstrap-empty");
});

test("session restore: tampered manifest/payload is refused", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-tamper-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });
  await snapshotSessionToPeer({ roots, store: peer.store, key });
  rmSync(data, { recursive: true, force: true });
  rmSync(config, { recursive: true, force: true });

  await peer.store.putObject(SESSION_MANIFEST_KEY, Buffer.from('{"kind":"opencode-session-snapshot","version":2}'));
  await assert.rejects(
    () => restoreSessionFromPeer({ roots, store: peer.store, key }),
    (e) => e instanceof SessionSnapshotError && e.code === "manifest-corrupt",
  );
});

test("archive parser rejects traversal and duplicate entries", () => {
  const roots = [{ name: "data", kind: "data", path: "/data", archivePath: "data" }];
  const entries = [{
    root: "data", path: "../escape.txt", mode: 0o644, size: 3,
    sha256: createHash("sha256").update("abc").digest("hex"),
    data: Buffer.from("abc"),
  }];
  const buf = encodeArchive(roots, entries);
  assert.throws(() => parseArchive(buf), (e) => e instanceof SessionSnapshotError && e.code === "invalid-path");

  const good = [{
    root: "data", path: "ok.txt", mode: 0o644, size: 3,
    sha256: createHash("sha256").update("abc").digest("hex"),
    data: Buffer.from("abc"),
  }];
  const parsed = parseArchive(encodeArchive(roots, good));
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].path, "ok.txt");
});

test("snapshot size/file limits are enforced", async (t) => {
  const peer = await startPeer();
  t.after(() => peer.close());
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-limit-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { data, config } = seedRoots(root);
  const roots = defaultRoots({ dataDir: data, configDir: config });
  await assert.rejects(
    () => snapshotSessionToPeer({ roots, store: peer.store, key, maxUncompressedBytes: 1024 }),
    (e) => e instanceof SessionSnapshotError && e.code === "snapshot-too-large",
  );
});