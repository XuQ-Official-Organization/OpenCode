// Writer lease unit tests (local rclone remotes stand in for B2/Proton).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLease } from "../src/content-sync/lease.mjs";

function makeRemote() {
  const base = mkdtempSync(join(tmpdir(), "lease-remote-"));
  return { base, remote: base };
}

test("lease: acquire then release frees the lock", async (t) => {
  const { remote } = makeRemote();
  const a = createLease({ remote, nodeId: "node-a", ttlMs: 5000 });
  assert.strictEqual(await a.acquire(), true);
  assert.strictEqual(a.isHeld(), true);
  // Same lease re-acquire (renew path) stays held.
  assert.strictEqual(await a.acquire(), true);
  await a.release();
  assert.strictEqual(a.isHeld(), false);
  // Another node can now acquire.
  const b = createLease({ remote, nodeId: "node-b", ttlMs: 5000 });
  assert.strictEqual(await b.acquire(), true);
  await b.release();
});

test("lease: another node cannot acquire while lease is valid", async (t) => {
  const { remote } = makeRemote();
  const a = createLease({ remote, nodeId: "node-a", ttlMs: 5000 });
  assert.strictEqual(await a.acquire(), true);
  const b = createLease({ remote, nodeId: "node-b", ttlMs: 5000 });
  assert.strictEqual(await b.acquire(), false);
  assert.strictEqual(b.isHeld(), false);
  await a.release();
});

test("lease: expired lease can be acquired by another node", async (t) => {
  const { remote } = makeRemote();
  const a = createLease({ remote, nodeId: "node-a", ttlMs: 1500 });
  assert.strictEqual(await a.acquire(), true);
  // Let it expire without renewing.
  await new Promise((r) => setTimeout(r, 2500));
  const b = createLease({ remote, nodeId: "node-b", ttlMs: 1500 });
  assert.strictEqual(await b.acquire(), true);
  // Holder's renew should now report lost.
  assert.strictEqual(await a.renew(), false);
  assert.strictEqual(a.isLost(), true);
  await b.release();
});
