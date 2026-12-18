import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPeerNodeServer, createHttpPeerTransport } from "../src/adapters/peer-node-server.mjs";
import { createPeerNodeStore, PeerBackupError } from "../src/adapters/backup-peer.mjs";

const PEER_TOKEN = "peer-http-test-token-0123456789-ABCDEFGH";
const AUTH = `Bearer ${PEER_TOKEN}`;
const T = 1_700_000_900_000;

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), "peer-authority-http-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

async function openPeer(root, authorityVerifier) {
  const peer = createPeerNodeServer({ directory: root, token: PEER_TOKEN, authorityVerifier });
  const bound = await peer.listen({ port: 0 });
  return { peer, baseUrl: `http://127.0.0.1:${bound.port}` };
}

function makeStore(baseUrl, token = AUTH, peerId = "peer-http-1") {
  const transport = createHttpPeerTransport({ baseUrl });
  return createPeerNodeStore({ transport, peerId, authHeader: token });
}

function manifest({ snapshotId = "snap-http-1", writerWorkerId = "writer-a", fencingEpoch = 4 } = {}) {
  return {
    snapshotId,
    writerWorkerId,
    fencingEpoch,
    sha256: "a".repeat(64),
    size: 123,
    takenAt: T,
    objectKey: `checkpoints/snapshots/${snapshotId}.enc.json`,
  };
}

test("authenticated peer HTTP authority and manifest endpoints persist across server restart", async (t) => {
  const root = tempRoot(t);
  let verified = 0;
  let currentPeer = await openPeer(root, async () => { verified++; return true; });
  t.after(async () => { await currentPeer.peer.close(); });

  const store = makeStore(currentPeer.baseUrl);
  assert.equal(store.supportsFencingAuthority, true);
  assert.equal(await store.getAuthority(), null);

  const unauthorized = await fetch(`${currentPeer.baseUrl}/authority`);
  assert.equal(unauthorized.status, 401);

  const advanced = await store.advanceAuthority({ writerWorkerId: "writer-a", fencingEpoch: 4, now: T });
  assert.equal(advanced.ok, true);
  assert.equal(advanced.advanced, true);
  assert.deepEqual(await store.getAuthority(), {
    writerWorkerId: "writer-a",
    fencingEpoch: 4,
    advancedAt: T,
  });

  const m = manifest();
  const published = await store.publishCheckpointManifest(m, null);
  assert.equal(published.ok, true);
  assert.match(published.etag, /^"[0-9a-f]{64}"$/);
  assert.deepEqual(await store.getCheckpointManifest(), { manifest: m, etag: published.etag });

  await assert.rejects(
    store.publishCheckpointManifest(m, null),
    (error) => error instanceof PeerBackupError && error.status === 412,
  );
  await assert.rejects(
    store.advanceAuthority({ writerWorkerId: "writer-a", fencingEpoch: 3, now: T + 1 }),
    (error) => error instanceof PeerBackupError && error.status === 409,
  );
  await assert.rejects(
    store.publishCheckpointManifest(manifest({ snapshotId: "wrong-writer", writerWorkerId: "writer-b", fencingEpoch: 4 }), published.etag),
    (error) => error instanceof PeerBackupError && error.status === 409,
  );

  assert.ok(verified >= 4, "peer asks the independent D1 verifier before every authority change/publication");
  await currentPeer.peer.close();
  currentPeer = await openPeer(root, async () => true);
  const restartedStore = makeStore(currentPeer.baseUrl);
  assert.deepEqual(await restartedStore.getAuthority(), {
    writerWorkerId: "writer-a",
    fencingEpoch: 4,
    advancedAt: T,
  });
  assert.deepEqual(await restartedStore.getCheckpointManifest(), { manifest: m, etag: published.etag });

  const hiddenDb = await fetch(
    `${currentPeer.baseUrl}/objects/${encodeURIComponent(".peer-authority.sqlite")}`,
    { headers: { Authorization: AUTH } },
  );
  assert.equal(hiddenDb.status, 400, "the SQLite authority DB is not addressable through the object API");
});

test("peer authority endpoint fails closed when independent D1 verifier rejects or is unavailable", async (t) => {
  const root = tempRoot(t);
  let current = { writerWorkerId: "writer-b", fencingEpoch: 5 };
  let unavailable = false;
  const { peer, baseUrl } = await openPeer(root, async ({ writerWorkerId, fencingEpoch }) => {
    if (unavailable) throw new Error("D1 unavailable");
    return writerWorkerId === current.writerWorkerId && fencingEpoch === current.fencingEpoch;
  });
  t.after(() => peer.close());
  const store = makeStore(baseUrl);

  await assert.rejects(
    store.advanceAuthority({ writerWorkerId: "writer-a", fencingEpoch: 4 }),
    (error) => error instanceof PeerBackupError && error.status === 403,
  );
  assert.equal(await store.getAuthority(), null);

  await store.advanceAuthority({ writerWorkerId: "writer-b", fencingEpoch: 5 });
  current = { writerWorkerId: "writer-c", fencingEpoch: 6 };
  unavailable = true;
  await assert.rejects(
    store.advanceAuthority({ writerWorkerId: "writer-c", fencingEpoch: 6 }),
    (error) => error instanceof PeerBackupError && error.status === 503,
  );
});

test("peer authority control endpoints remain disabled without an independent verifier", async (t) => {
  const root = tempRoot(t);
  const { peer, baseUrl } = await openPeer(root, undefined);
  t.after(() => peer.close());
  const response = await fetch(`${baseUrl}/authority`, { headers: { Authorization: AUTH } });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, reason: "authority-control-not-configured" });
});

test("separate peer server instances serialize authority changes through the shared SQLite database", async (t) => {
  const root = tempRoot(t);
  const first = await openPeer(root, async () => true);
  const second = await openPeer(root, async () => true);
  t.after(async () => {
    await first.peer.close();
    await second.peer.close();
  });
  const a = makeStore(first.baseUrl, AUTH, "peer-a");
  const b = makeStore(second.baseUrl, AUTH, "peer-b");

  const results = await Promise.allSettled([
    a.advanceAuthority({ writerWorkerId: "writer", fencingEpoch: 4, now: T }),
    b.advanceAuthority({ writerWorkerId: "writer", fencingEpoch: 5, now: T + 1 }),
  ]);
  assert.ok(results.some((result) => result.status === "fulfilled"));
  const authority = await a.getAuthority();
  assert.deepEqual(authority, {
    writerWorkerId: "writer",
    fencingEpoch: 5,
    advancedAt: T + 1,
  });
});
