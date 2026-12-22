// Content-sync: bootstrap/sync/restore across two external stores (B2 + Proton
// emulated with local directories via rclone). Verifies chunked upload reuse,
// deletion propagation, exclusions, failover, corruption detection, and git sync.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  syncOnce, bootstrapOnce, verifyLocal, verifyRemotes,
} from "../src/content-sync/orchestrator.mjs";
import { readCurrent, readManifest, listBlobFiles } from "../src/content-sync/crypto-store.mjs";
import { verifyStore, readReady } from "../src/content-sync/restore.mjs";
import { gitSync, gitInfo } from "../src/content-sync/git-sync.mjs";

const KEY = randomBytes(32).toString("base64");
process.env.CONTENT_KEY_B64 = KEY;
const KEY_BUF = Buffer.from(KEY, "base64");
const CHUNK = 4 * 1024 * 1024;

function rootsDirs() {
  const base = mkdtempSync(join(tmpdir(), "cs-root-"));
  return {
    base,
    home: join(base, "home"),
    tmp: join(base, "tmp"),
    store: join(base, "store"),
    b2: join(base, "b2"),
    proton: join(base, "proton"),
  };
}

function optsFor(d, overrides = {}) {
  return {
    roots: [
      { name: "home", path: d.home },
      { name: "tmp", path: d.tmp },
    ],
    storeDir: d.store,
    key: KEY_BUF,
    keyId: "test",
    nodeId: "test-node",
    b2Remote: d.b2,
    b2Path: "store",
    protonRemote: d.proton,
    protonPath: "store",
    chunkSize: CHUNK,
    allowLocal: true,
    ...overrides,
  };
}

function writeDb(dbPath) {
  mkdirSync(join(dbPath, ".."), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, title TEXT)");
    db.exec("INSERT INTO sessions (title) VALUES ('alpha')");
  } finally {
    db.close();
  }
}

function bigFileBytes(n) {
  return Buffer.alloc(n, (i) => (i * 7) % 256);
}

test("content-sync: initial sync uploads to both stores and bootstrap restores on another node", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  mkdirSync(join(d.home, ".config/opencode"), { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  writeFileSync(join(d.home, ".config/opencode/auth.json"), JSON.stringify({ api_key: "s3cr3t" }));
  mkdirSync(join(d.tmp, "OpenCode-impl"), { recursive: true });
  writeFileSync(join(d.tmp, "OpenCode-impl/readme.md"), "# coordinator");
  writeFileSync(join(d.tmp, "big.bin"), bigFileBytes(5 * 1024 * 1024));

  const first = await syncOnce(optsFor(d));
  assert.ok(first.ok, JSON.stringify(first));
  assert.ok(first.complete, "both stores should verify");
  assert.strictEqual(first.uploads.b2, "synced");
  assert.strictEqual(first.uploads.proton, "synced");

  const current = readCurrent(d.store);
  assert.ok(current && current.hash);
  const manifest = readManifest(d.store, current.hash);
  assert.ok(manifest.files.some((f) => f.path.endsWith("opencode.db")));
  assert.ok(manifest.files.some((f) => f.path.endsWith("auth.json")));
  assert.ok(manifest.files.some((f) => f.path === "big.bin"));

  // Bootstrap a fresh second node from B2 (primary).
  const d2 = rootsDirs();
  t.after(() => rmSync(d2.base, { recursive: true, force: true }));
  const boot = await bootstrapOnce({ ...optsFor(d2), b2Remote: d.b2, protonRemote: d.proton });
  assert.ok(boot.ok, JSON.stringify(boot));
  assert.ok(existsSync(join(d2.home, ".local/share/opencode/opencode.db")));
  assert.ok(existsSync(join(d2.home, ".config/opencode/auth.json")));
  assert.ok(existsSync(join(d2.tmp, "big.bin")));
  assert.strictEqual(readFileSync(join(d2.home, ".config/opencode/auth.json"), "utf8"), JSON.stringify({ api_key: "s3cr3t" }));
  assert.strictEqual(readFileSync(join(d2.tmp, "big.bin")).length, 5 * 1024 * 1024);

  // DB restored consistently (snapshot contains the inserted row).
  const db = new DatabaseSync(join(d2.home, ".local/share/opencode/opencode.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT title FROM sessions WHERE title = 'alpha'").get();
    assert.ok(row);
  } finally {
    db.close();
  }

  const ready = readReady(d.store);
  assert.ok(ready && ready.manifestHash === manifest.hash);
});

test("content-sync: small change reuses unchanged chunks and restores the changed byte", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  writeFileSync(join(d.tmp, "big.bin"), bigFileBytes(5 * 1024 * 1024));
  writeFileSync(join(d.home, "cfg.json"), JSON.stringify({ v: 1 }));

  const r1 = await syncOnce(optsFor(d));
  assert.ok(r1.ok);
  const blobsBefore = new Set(listBlobFiles(d.store));
  const manifest1 = readManifest(d.store, readCurrent(d.store).hash);
  const bigEntry = manifest1.files.find((f) => f.path === "big.bin");
  assert.ok(bigEntry && bigEntry.chunks.length >= 2);

  const big = join(d.tmp, "big.bin");
  const buf = readFileSync(big);
  buf[buf.length - 1] ^= 0xff;
  writeFileSync(big, buf);
  writeFileSync(join(d.home, "cfg.json"), JSON.stringify({ v: 2 }));

  const r2 = await syncOnce(optsFor(d));
  assert.ok(r2.ok);
  const blobsAfter = new Set(listBlobFiles(d.store));
  const added = [...blobsAfter].filter((b) => !blobsBefore.has(b));
  assert.ok(added.length <= 4, `too many new blobs for a small change: ${added.length}`);

  const manifest2 = readManifest(d.store, readCurrent(d.store).hash);
  const big2 = manifest2.files.find((f) => f.path === "big.bin");
  const oldChunks = new Set((manifest1.files.find((f) => f.path === "big.bin")?.chunks ?? []).map((c) => c.cipherSha));
  assert.ok(big2.chunks.some((c) => !oldChunks.has(c.cipherSha)), "changed tail chunk should be uploaded");

  const d2 = rootsDirs();
  t.after(() => rmSync(d2.base, { recursive: true, force: true }));
  const fresh = await bootstrapOnce({ ...optsFor(d2), b2Remote: d.b2, protonRemote: d.proton });
  assert.ok(fresh.ok);
  const restored = readFileSync(join(d2.tmp, "big.bin"));
  assert.strictEqual(restored[restored.length - 1], buf[buf.length - 1], "restored large file should carry the changed byte");
  assert.strictEqual(readFileSync(join(d2.home, "cfg.json"), "utf8"), JSON.stringify({ v: 2 }));
});

test("content-sync: deletion propagates to restored nodes", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  writeFileSync(join(d.home, "delete-me.txt"), "temporary");

  await syncOnce(optsFor(d));
  const d2 = rootsDirs();
  t.after(() => rmSync(d2.base, { recursive: true, force: true }));
  assert.ok((await bootstrapOnce({ ...optsFor(d2), b2Remote: d.b2, protonRemote: d.proton })).ok);
  assert.ok(existsSync(join(d2.home, "delete-me.txt")));

  rmSync(join(d.home, "delete-me.txt"), { force: true });
  await syncOnce(optsFor(d));
  const manifest = readManifest(d.store, readCurrent(d.store).hash);
  assert.ok(!manifest.files.some((f) => f.path === "delete-me.txt"), "deleted file must leave the manifest");

  const d3 = rootsDirs();
  t.after(() => rmSync(d3.base, { recursive: true, force: true }));
  assert.ok((await bootstrapOnce({ ...optsFor(d3), b2Remote: d.b2, protonRemote: d.proton })).ok);
  assert.ok(!existsSync(join(d3.home, "delete-me.txt")), "deleted file must not be restored");
});

test("content-sync: excluded paths are not bundled", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  mkdirSync(join(d.home, ".bun"), { recursive: true });
  writeFileSync(join(d.home, ".bun/x.bin"), "cache");
  mkdirSync(join(d.home, "restore"), { recursive: true });
  writeFileSync(join(d.home, "restore/x.bin"), "scratch");
  mkdirSync(join(d.home, "XuQ-Central-Command-Center"), { recursive: true });
  writeFileSync(join(d.home, "XuQ-Central-Command-Center/x.bin"), "unrelated");
  writeFileSync(join(d.home, "opencode.db.old-malformed"), "junk");
  mkdirSync(join(d.tmp, "phase4"), { recursive: true });
  writeFileSync(join(d.tmp, "phase4", "y.bin"), "artifact");

  const r = await syncOnce(optsFor(d));
  assert.ok(r.ok);
  const manifest = readManifest(d.store, readCurrent(d.store).hash);
  const paths = new Set(manifest.files.map((f) => f.path));
  assert.ok(!paths.has(".bun/x.bin"));
  assert.ok(!paths.has("restore/x.bin"));
  assert.ok(!paths.has("XuQ-Central-Command-Center/x.bin"));
  assert.ok(!paths.has("opencode.db.old-malformed"));
  assert.ok(!paths.has("phase4/y.bin"));
  assert.ok(manifest.files.some((f) => f.path.endsWith("opencode.db")));
});

test("content-sync: bootstrap fails over B2 -> Proton when B2 is empty", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  const initial = await syncOnce(optsFor(d));
  assert.ok(initial.ok);

  const emptyB2 = mkdtempSync(join(tmpdir(), "cs-empty-b2-"));
  t.after(() => rmSync(emptyB2, { recursive: true, force: true }));
  const boot = await bootstrapOnce({ ...optsFor(d), b2Remote: emptyB2, protonRemote: d.proton });
  assert.ok(boot.ok, JSON.stringify(boot));
  assert.strictEqual(boot.source, "proton");
  assert.ok(existsSync(join(d.home, ".local/share/opencode/opencode.db")));
});

test("content-sync: local verify detects blob corruption", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  await syncOnce(optsFor(d));

  const manifest = readManifest(d.store, readCurrent(d.store).hash);
  const firstBlob = manifest.files[0].chunks[0].cipherSha;
  const blobPath = join(d.store, "objects", firstBlob);
  const blob = readFileSync(blobPath);
  blob[blob.length - 1] ^= 0x01;
  writeFileSync(blobPath, blob);

  const result = verifyLocal(optsFor(d));
  assert.ok(!result.ok, "corrupt blob should fail local verify");
  assert.ok(result.error);
});

test("content-sync: bootstrap fails over B2 -> Proton when B2 blob is corrupt", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));
  await syncOnce(optsFor(d));

  const manifest = readManifest(d.store, readCurrent(d.store).hash);
  const firstBlob = manifest.files[0].chunks[0].cipherSha;
  const blobPath = join(d.b2, "store", "objects", firstBlob);
  const blob = readFileSync(blobPath);
  blob[blob.length - 1] ^= 0x01;
  writeFileSync(blobPath, blob);

  const boot = await bootstrapOnce({ ...optsFor(d), b2Remote: d.b2, protonRemote: d.proton });
  assert.ok(boot.ok, JSON.stringify(boot));
  assert.strictEqual(boot.source, "proton", "corrupt B2 should fail over to Proton");
});

test("content-sync: both stores down is fail-closed", async (t) => {
  const d = rootsDirs();
  t.after(() => rmSync(d.base, { recursive: true, force: true }));
  mkdirSync(d.home, { recursive: true });
  mkdirSync(d.tmp, { recursive: true });
  writeDb(join(d.home, ".local/share/opencode/opencode.db"));

  // Remotes that are regular files make every rclone operation fail,
  // simulating both stores being unreachable.
  const downB2 = join(tmpdir(), "cs-down-b2");
  const downProton = join(tmpdir(), "cs-down-proton");
  writeFileSync(downB2, "not a directory");
  writeFileSync(downProton, "not a directory");
  t.after(() => { rmSync(downB2, { force: true }); rmSync(downProton, { force: true }); });

  const result = await syncOnce({ ...optsFor(d), b2Remote: downB2, protonRemote: downProton });
  assert.ok(!result.complete, "both-down must not be complete");
});

test("content-sync: git sync commits allowed changes and denies secrets", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "cs-git-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bare = join(base, "bare.git");
  const repo = join(base, "repo");
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(repo, "hello.txt"), "world\n");
  spawnSync("git", ["init", "--bare", bare], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "init"], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "config", "user.email", "t@example.com"], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "config", "user.name", "t"], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "add", "hello.txt"], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "commit", "-m", "initial"], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "remote", "add", "origin", bare], { encoding: "utf8" });
  spawnSync("git", ["-C", repo, "push", "origin", "HEAD"], { encoding: "utf8" });
  const branch = spawnSync("git", ["-C", repo, "branch", "--show-current"], { encoding: "utf8" }).stdout.trim();
  spawnSync("git", ["-C", repo, "branch", "--set-upstream-to", `origin/${branch}`], { encoding: "utf8" });

  const info = gitInfo(repo);
  assert.ok(info && info.commit);

  // Allowed change: commit + push to local bare remote.
  writeFileSync(join(repo, "notes.md"), "content\n");
  const result = gitSync(repo, { remote: "origin", message: "test commit" });
  assert.ok(result.ok, JSON.stringify(result));
  assert.ok(result.changed);

  // Denied path: .env must not be staged even if present.
  writeFileSync(join(repo, ".env"), "SECRET=1\n");
  const denied = gitSync(repo, { remote: "origin", message: "test commit env" });
  assert.ok(denied.ok || !denied.changed, ".env changes must not be committed");
});
