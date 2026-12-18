import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PeerAuthorityStore, PeerAuthorityError } from "../src/adapters/peer-authority.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "peer-authority-"));
  const databasePath = join(dir, "authority.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, databasePath };
}

test("authority watermark initializes, advances monotonically, and retries idempotently", (t) => {
  const { databasePath } = fixture(t);
  const store = new PeerAuthorityStore({ databasePath });
  assert.equal(store.getAuthority(), null);
  assert.equal(store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 7, now: 10 }).advanced, true);
  assert.equal(store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 7, now: 11 }).advanced, false);
  assert.deepEqual(store.getAuthority(), { writerWorkerId: "worker-a", fencingEpoch: 7, advancedAt: 10 });
  assert.equal(store.advanceAuthority({ writerWorkerId: "worker-b", fencingEpoch: 8, now: 12 }).advanced, true);
  assert.deepEqual(store.getAuthority(), { writerWorkerId: "worker-b", fencingEpoch: 8, advancedAt: 12 });
  store.close();
});

test("rejects epoch regression and same-epoch writer substitution", (t) => {
  const { databasePath } = fixture(t);
  const store = new PeerAuthorityStore({ databasePath });
  store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 4 });
  assert.throws(() => store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 3 }),
    (e) => e instanceof PeerAuthorityError && e.code === "authority-epoch-regression");
  assert.throws(() => store.advanceAuthority({ writerWorkerId: "worker-b", fencingEpoch: 4 }),
    (e) => e instanceof PeerAuthorityError && e.code === "authority-epoch-conflict");
  store.close();
});

test("manifest publication is authority-bound and CAS-serialized in the same SQLite transaction", (t) => {
  const { databasePath } = fixture(t);
  const store = new PeerAuthorityStore({ databasePath });
  const manifest = { snapshotId: "s1", writerWorkerId: "worker-a", fencingEpoch: 1, sha256: "a".repeat(64), size: 1, takenAt: 1, objectKey: "checkpoints/snapshots/s1.enc.json" };
  assert.throws(() => store.publishManifest({ manifest }),
    (e) => e instanceof PeerAuthorityError && e.code === "authority-missing");
  store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 1 });
  const first = store.publishManifest({ manifest, expectedEtag: null });
  assert.equal(first.ok, true);
  assert.deepEqual(JSON.parse(store.getManifest().body.toString()), manifest);
  assert.throws(() => store.publishManifest({ manifest: { ...manifest, snapshotId: "s2", objectKey: "checkpoints/snapshots/s2.enc.json" }, expectedEtag: null }),
    (e) => e instanceof PeerAuthorityError && e.code === "manifest-cas-conflict");
  assert.throws(() => store.publishManifest({
    manifest: { ...manifest, snapshotId: "old", objectKey: "checkpoints/snapshots/old.enc.json", writerWorkerId: "worker-old", fencingEpoch: 0 },
    expectedEtag: first.etag,
  }), (e) => e instanceof PeerAuthorityError && e.code === "authority-mismatch");
  store.close();
});

test("advancing authority fences a stale publisher even with the current manifest ETag", (t) => {
  const { databasePath } = fixture(t);
  const store = new PeerAuthorityStore({ databasePath });
  store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 9 });
  const first = store.publishManifest({
    manifest: { snapshotId: "s9", writerWorkerId: "worker-a", fencingEpoch: 9, sha256: "9".repeat(64), size: 9, takenAt: 9, objectKey: "checkpoints/snapshots/s9.enc.json" },
    expectedEtag: null,
  });
  store.advanceAuthority({ writerWorkerId: "worker-b", fencingEpoch: 10 });
  assert.throws(() => store.publishManifest({
    manifest: { snapshotId: "stale", writerWorkerId: "worker-a", fencingEpoch: 9, sha256: "a".repeat(64), size: 1, takenAt: 10, objectKey: "checkpoints/snapshots/stale.enc.json" },
    expectedEtag: first.etag,
  }), (e) => e instanceof PeerAuthorityError && e.code === "authority-mismatch");
  store.close();
});

test("authority watermark and manifest survive store restart", (t) => {
  const { databasePath } = fixture(t);
  let store = new PeerAuthorityStore({ databasePath });
  store.advanceAuthority({ writerWorkerId: "worker-a", fencingEpoch: 12, now: 99 });
  const published = store.publishManifest({
    manifest: { snapshotId: "durable", writerWorkerId: "worker-a", fencingEpoch: 12, sha256: "d".repeat(64), size: 12, takenAt: 99, objectKey: "checkpoints/snapshots/durable.enc.json" },
    expectedEtag: null,
  });
  store.close();
  store = new PeerAuthorityStore({ databasePath });
  assert.deepEqual(store.getAuthority(), { writerWorkerId: "worker-a", fencingEpoch: 12, advancedAt: 99 });
  assert.equal(store.getManifest().etag, published.etag);
  assert.equal(JSON.parse(store.getManifest().body.toString()).snapshotId, "durable");
  store.close();
});
