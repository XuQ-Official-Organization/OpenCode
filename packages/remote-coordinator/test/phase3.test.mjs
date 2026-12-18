import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { handleRequest, RATE_LIMIT_MAX_TRACKED_KEYS } from "../../../workers/ingress/src/index.js";
import { backupToR2, restoreFromR2 } from "../src/adapters/backup-remote.mjs";
import { Ledger } from "../src/ledger.mjs";

const BIN = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "remote-coordinator.mjs");
const TEST_ORIGIN_AUTH_TOKEN = "phase3-origin-auth-token-0123456789-ABCDEFGH";
const runCli = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", env: { ...process.env, ...env } });

// ---------- Cloudflare Worker (Phase B1 code; tests use injected fetch) ----------
test("worker: health probes upstream; private origin auth is injected and client auth is preserved", async () => {
  const env = { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", ORIGIN_HEALTH_PATH: "/api/info" };
  const calls = [];
  const fakeFetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/origin\.internal\/api\/info/);
    const headers = new Headers(init.headers);
    calls.push({ authorization: headers.get("authorization"), originAuth: headers.get("x-origin-auth") });
    assert.equal(headers.get("x-origin-auth"), TEST_ORIGIN_AUTH_TOKEN);
    return new Response(JSON.stringify({ from: "origin", method: init.method }), { status: 200, headers: { "content-type": "application/json" } });
  };
  // Audit 7.1: health reflects actual upstream, not "worker handler is running".
  const health = await handleRequest(new Request("https://ing.example/healthz"), env, fakeFetch);
  assert.equal(health.status, 200);
  const hj = await health.json();
  assert.equal(hj.status, "ok");
  assert.equal(hj.ready, true);

  // Liveness never probes upstream and needs no origin configured (§7 B5).
  const live = await handleRequest(new Request("https://ing.example/livez"), {}, async () => { throw new Error("must not be called"); });
  assert.equal(live.status, 200);
  assert.equal((await live.json()).liveness, true);

  const noauth = await handleRequest(new Request("https://ing.example/api/info"), env, fakeFetch);
  assert.equal(noauth.status, 200);
  assert.equal(calls.at(-1).authorization, null);
  assert.equal(calls.at(-1).originAuth, TEST_ORIGIN_AUTH_TOKEN);

  const wrong = await handleRequest(new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer nope" } }), env, fakeFetch);
  assert.equal(wrong.status, 200);
  assert.equal(calls.at(-1).authorization, "Bearer nope");

  const ok = await handleRequest(new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer worker-token" } }), env, fakeFetch);
  assert.equal(ok.status, 200);
  assert.equal(calls.at(-1).authorization, "Bearer worker-token");
  assert.equal(ok.headers.get("strict-transport-security")?.includes("max-age"), true);
  assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await ok.json(), { from: "origin", method: "GET" });
});

test("worker: healthz degrades on upstream failures/missing origin; data routes fail closed without origin", async () => {
  const badUp = await handleRequest(new Request("https://ing.example/healthz"), { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal" }, async () => new Response("no", { status: 503 }));
  assert.equal(badUp.status, 502);
  assert.equal((await badUp.json()).status, "degraded");

  const down = await handleRequest(new Request("https://ing.example/healthz"), { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal" }, async () => { throw new Error("connect failed"); });
  assert.equal(down.status, 502);
  assert.equal((await down.json()).reason, "upstream_unreachable");

  const noOriginHealth = await handleRequest(new Request("https://ing.example/healthz"), { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN }, async () => new Response("x"));
  assert.equal(noOriginHealth.status, 503);

  const noOrigin = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN },
    async () => new Response("x"),
  );
  assert.equal(noOrigin.status, 500);

  const downRoute = await handleRequest(
    new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer t" } }),
    { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal" },
    async () => { throw new Error("connect failed"); },
  );
  assert.equal(downRoute.status, 502);

  // Body cap parity (§3.4 true streaming): a reading fetch pumps the
  // counting transform; the crossing chunk errors the stream, the fetch
  // rejects, and the handler answers 413 (never a buffered pre-check).
  let upstreamHits = 0;
  const big = await handleRequest(
    new Request("https://ing.example/api/info", { method: "POST", headers: { Authorization: "Bearer t" }, body: "x".repeat(2000) }),
    { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", MAX_BODY_BYTES: "100" },
    async (url, init) => {
      upstreamHits++;
      const reader = init.body.getReader();
      for (;;) {
        const { done } = await reader.read();
        if (done) break;
      }
      return new Response("ok");
    },
  );
  assert.equal(big.status, 413);
  assert.equal(upstreamHits, 1);
});

// ---------- R2 backup wiring (fake R2 double; L2 only) ----------
function fakeR2() {
  const store = new Map();
  return {
    store,
    async putObject(key, bytes) { store.set(key, Buffer.from(bytes)); return { ok: true, key, size: bytes.length }; },
    async getObject(key) { return store.has(key) ? Buffer.from(store.get(key)) : null; },
    async headObject(key) { return store.has(key) ? { size: store.get(key).length, etag: "x" } : null; },
    async deleteObject(key) { store.delete(key); return { ok: true }; },
  };
}

test("worker: edge rate-limit binding enforced when configured; binding error falls back to bounded isolate limiter (§7 B7)", async () => {
  const req = (ip) => new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer tok", "cf-connecting-ip": ip } });
  const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  // Binding denies → 429 before auth/upstream.
  let upstreamCalls = 0;
  const denied = await handleRequest(req("203.0.113.1"), { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", EDGE_RATE_LIMITER: { limit: async () => ({ success: false }) } }, async (...a) => { upstreamCalls++; return okFetch(...a); });
  assert.equal(denied.status, 429);
  assert.equal(upstreamCalls, 0);
  // Binding allows → proxied normally.
  const allowed = await handleRequest(req("203.0.113.2"), { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", EDGE_RATE_LIMITER: { limit: async () => ({ success: true }) } }, okFetch);
  assert.equal(allowed.status, 200);
  // Binding throws → bounded isolate fallback (max 1): first passes, second 429, never fail-open.
  const throwing = { limit: async () => { throw new Error("binding down"); } };
  const env = { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", EDGE_RATE_LIMITER: throwing, RATE_LIMIT_MAX: "1" };
  assert.equal((await handleRequest(req("203.0.113.3"), env, okFetch)).status, 200);
  assert.equal((await handleRequest(req("203.0.113.3"), env, okFetch)).status, 429);
});

test("worker: malformed edge verdict fails closed; binding without limit() falls back bounded (§5.3)", async () => {
  let upstreamCalls = 0;
  const countingFetch = async () => { upstreamCalls++; return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }); };
  const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  const envBase = { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal" };
  const req = (ip, authed = true) => new Request("https://ing.example/api/info", {
    headers: { ...(authed ? { Authorization: "Bearer tok" } : {}), "cf-connecting-ip": ip },
  });
  // Malformed verdicts (undefined / {} / null) -> fail closed 429, upstream untouched.
  let n = 0;
  for (const limit of [async () => undefined, async () => ({}), async () => null]) {
    const r = await handleRequest(req(`198.51.100.${10 + n++}`), { ...envBase, EDGE_RATE_LIMITER: { limit } }, countingFetch);
    assert.equal(r.status, 429);
  }
  assert.equal(upstreamCalls, 0);
  // Rate limiting precedes auth: unauthenticated + denied binding -> 429, not 401.
  const unauth = await handleRequest(req("198.51.101.9", false), { ...envBase, EDGE_RATE_LIMITER: { limit: async () => ({ success: false }) } }, countingFetch);
  assert.equal(unauth.status, 429);
  assert.equal(upstreamCalls, 0);
  // Binding object without limit() -> bounded isolate fallback (max 1), never fail-open.
  const env = { ...envBase, EDGE_RATE_LIMITER: {}, RATE_LIMIT_MAX: "1" };
  assert.equal((await handleRequest(req("198.51.102.1"), env, okFetch)).status, 200);
  assert.equal((await handleRequest(req("198.51.102.1"), env, okFetch)).status, 429);
});

test("worker: isolate limiter memory bounded — oldest tracked key evicted beyond cap (§5.2)", async () => {
  const okFetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  const env = { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal", RATE_LIMIT_MAX: "1" };
  const ipFor = (k) => `203.0.${(k >> 8) & 255}.${k & 255}`;
  const req = (k) => new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer tok", "cf-connecting-ip": ipFor(k) } });
  assert.equal((await handleRequest(req(0), env, okFetch)).status, 200);
  assert.equal((await handleRequest(req(0), env, okFetch)).status, 429); // tracked and over limit
  for (let k = 1; k <= RATE_LIMIT_MAX_TRACKED_KEYS; k++) {
    assert.equal((await handleRequest(req(k), env, okFetch)).status, 200);
  }
  // Key 0 was the oldest tracked key and was evicted at the cap: fresh bucket passes again.
  assert.equal((await handleRequest(req(0), env, okFetch)).status, 200);
  // The newest key is still tracked and limited.
  assert.equal((await handleRequest(req(RATE_LIMIT_MAX_TRACKED_KEYS), env, okFetch)).status, 429);
});

test("worker: client cancellation before upstream headers aborts the pending fetch (§7 B6)", async () => {
  const client = new AbortController();
  let sawAbortSignal = false;
  const hangingFetch = (_url, init) => new Promise((_resolve, reject) => {
    sawAbortSignal = Boolean(init.signal);
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  const env = { ORIGIN_AUTH_TOKEN: TEST_ORIGIN_AUTH_TOKEN, ORIGIN_URL: "https://origin.internal" };
  const req = new Request("https://ing.example/api/info", { headers: { Authorization: "Bearer tok" }, signal: client.signal });
  const pending = handleRequest(req, env, hangingFetch);
  client.abort();
  const res = await pending;
  assert.equal(sawAbortSignal, true);
  assert.equal(res.status, 502);
});

test("backupToR2/restoreFromR2: ciphertext-only roundtrip with integrity verification", async () => {
  const dir = mkdtempSync(join(tmpdir(), "r2bk-"));
  try {
    const src = join(dir, "ledger.db");
    const l = new Ledger(src);
    l.enrollWorker({ workerId: "w1", providerId: "node-a", kind: "primary", arch: "arm64", now: 1700000600000 });
    l.recordQuota("p", "cpu", 7, 100, 1700000600000);
    l.close();

    const r2 = fakeR2();
    const key = randomBytes(32);
    const manifest = await backupToR2({
      sourceDbPath: src, workDir: dir, key, r2,
      snapshotId: "snap-r2-1", writerWorkerId: "w1", fencingEpoch: 0, now: 1700000600000,
    });
    assert.equal(manifest.objectKey, "backups/snap-r2-1.enc.json");
    const stored = r2.store.get(manifest.objectKey);
    assert.ok(stored);
    // plaintext SQLite header must NOT appear in stored ciphertext payload
    assert.equal(stored.includes("SQLite format 3"), false);

    const target = join(dir, "restored.db");
    const res = await restoreFromR2({ r2, manifest, key, targetDbPath: target });
    assert.equal(res.restoreVerified, true);
    const db = new DatabaseSync(target, { readOnly: true });
    assert.equal(db.prepare("SELECT used FROM quota_records WHERE provider_id='p'").get().used, 7);
    db.close();

    // wrong key refused; an existing target DB is preserved byte-identical
    const preserved = join(dir, "preserved.db");
    writeFileSync(preserved, "ORIGINAL-SESSION");
    await assert.rejects(() => restoreFromR2({ r2, manifest, key: randomBytes(32), targetDbPath: preserved }));
    assert.equal(readFileSync(preserved, "utf8"), "ORIGINAL-SESSION");
    assert.equal(existsSync(preserved + ".restore.tmp"), false);
    assert.equal(existsSync(target + ".restore.tmp"), false);

    // Cross-adapter portability (WS-13): the same ciphertext bytes copied to
    // an independent storage instance restore without the originating
    // adapter. L2 doubles only — real-provider evidence remains G3.
    const providerB = fakeR2();
    providerB.store.set(manifest.objectKey, Buffer.from(stored));
    const targetB = join(dir, "restored-b.db");
    const resB = await restoreFromR2({ r2: providerB, manifest, key, targetDbPath: targetB });
    assert.equal(resB.restoreVerified, true);
    const dbB = new DatabaseSync(targetB, { readOnly: true });
    assert.equal(dbB.prepare("SELECT used FROM quota_records WHERE provider_id='p'").get().used, 7);
    dbB.close();
    // A tampered copy on the second adapter is refused; target preserved.
    const tampered = Buffer.from(stored);
    tampered[tampered.length - 1] ^= 1;
    providerB.store.set(manifest.objectKey, tampered);
    const preservedB = join(dir, "preserved-b.db");
    writeFileSync(preservedB, "ORIGINAL-B");
    await assert.rejects(() => restoreFromR2({ r2: providerB, manifest, key, targetDbPath: preservedB }));
    assert.equal(readFileSync(preservedB, "utf8"), "ORIGINAL-B");
    // snapshotId traversal is refused before any local/remote write path is formed
    await assert.rejects(
      () => backupToR2({ sourceDbPath: src, workDir: dir, key, r2, snapshotId: "../evil", writerWorkerId: "w1", fencingEpoch: 0, now: 1700000600000 }),
      /snapshotId/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- CLI ----------
test("CLI: --help exits 0 with usage; unknown command exits 3", () => {
  const h = runCli(["--help"]);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /init-db/);
  const u = runCli(["bogus"]);
  assert.equal(u.status, 3);
  // Final-boundary redaction: secret-shaped argv/error text never reaches
  // stdout raw (unknown-command echo and top-level catch alike).
  const leaked = runCli(["token=fakeCliSecretValue9"]);
  assert.equal(leaked.status, 3);
  assert.ok(!leaked.stdout.includes("fakeCliSecretValue9"));
  assert.ok(leaked.stdout.includes("[REDACTED]"));
  const keyEnv = { COORD_KEY: randomBytes(32).toString("base64") };
  const bk = runCli(["backup", "token=fakeBackupSecretValue9.db", "payload.enc.json", "--key-env", "COORD_KEY"], keyEnv);
  assert.equal(bk.status, 1);
  assert.ok(!bk.stdout.includes("fakeBackupSecretValue9"));
});

test("CLI: init-db + backup + restore roundtrip with env-supplied key", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-"));
  try {
    const keyB64 = randomBytes(32).toString("base64");
    const env = { COORD_KEY: keyB64 };
    const dbPath = join(dir, "ledger.db");
    let r = runCli(["init-db", dbPath], env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).ok, true);
    assert.equal(existsSync(dbPath), true);

    const payload = join(dir, "snap.enc.json");
    r = runCli(["backup", dbPath, payload, "--key-env", "COORD_KEY"], env);
    assert.equal(r.status, 0, r.stderr);
    const manifest = JSON.parse(r.stdout).manifest;
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));

    const target = join(dir, "restored.db");
    r = runCli(["restore", payload, target, "--key-env", "COORD_KEY", "--manifest", join(dir, "manifest.json")], env);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).restoreVerified, true);
    const db = new DatabaseSync(target, { readOnly: true });
    db.prepare("SELECT epoch FROM writer_epoch WHERE id=1").get();
    db.close();
    assert.equal(existsSync(target + ".restore.tmp"), false);
    assert.equal(existsSync(payload + ".enc.tmp"), false);

    // missing secret env refused (exit 3), value never printed
    r = runCli(["backup", dbPath, join(dir, "x.json"), "--key-env", "COORD_KEY"], {});
    assert.equal(r.status, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI: serve refuses launch with missing/Android binary (preflight fail-closed, exit 2)", () => {
  const r = runCli(["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--origin-auth-token-env", "COORD_TOKEN"], {
    COORD_TOKEN: randomBytes(32).toString("base64"),
  });
  assert.equal(r.status, 2);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, false);
  assert.match(JSON.stringify(j), /preflight|binary/);
  assert.equal(r.stdout.includes("COORD_TOKEN"), false);
});

test("CLI: serve validates ingress/TLS config before preflight; quota input validated", () => {
  const env = { COORD_TOKEN: "phase3-origin-auth-token-0123456789-ABCDEFGH" };
  let r = runCli(["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--origin-auth-token-env", "COORD_TOKEN", "--tls-key", "/tmp/key.pem"], env);
  assert.equal(r.status, 3);
  assert.match(r.stdout, /tls-key and --tls-cert together/);
  r = runCli(["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--origin-auth-token-env", "COORD_TOKEN", "--ingress-port", "70000"], env);
  assert.equal(r.status, 3);
  assert.match(r.stdout, /ingress-port/);
  // Dedicated daemon-password env named but unset: config refusal (exit 3)
  // before preflight/spawn; the value is never required via argv/inheritance.
  r = runCli(["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--origin-auth-token-env", "COORD_TOKEN", "--daemon-password-env", "COORD_DAEMON_PW_UNSET"], env);
  assert.equal(r.status, 3);
  assert.match(r.stdout, /daemon-password-env/);
  r = runCli(["quota", "--used", "-1", "--limit", "100"]);
  assert.equal(r.status, 3);
});

test("CLI: quota command prints threshold state", () => {
  const r = runCli(["quota", "--used", "90", "--limit", "100"]);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).state, "CRITICAL");
});

test("CLI: success-path stdout is secret-redacted too (argv-derived path never raw)", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-redact-"));
  try {
    // argv-derived string in a SUCCESS object (init-db echoes the db path):
    // the final log boundary must redact it just like failure objects.
    const dbPath = join(dir, "token=fakeSuccessSecretValue9.db");
    const r = runCli(["init-db", dbPath]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes("fakeSuccessSecretValue9"));
    assert.ok(r.stdout.includes("[REDACTED]"));
    assert.equal(JSON.parse(r.stdout).ok, true);
    assert.equal(existsSync(dbPath), true); // on-disk path unaffected — only stdout is redacted
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI: --key-env requires canonical base64 32-byte key; lenient spellings refused before touching files", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-key-"));
  try {
    const dbPath = join(dir, "ledger.db");
    assert.equal(runCli(["init-db", dbPath]).status, 0);
    const good = randomBytes(32).toString("base64"); // canonical: 44 chars, one '=' pad
    const badForms = [
      good.replace(/=+$/, ""), // unpadded (Buffer.from would still decode it)
      `${good.slice(0, 10)} ${good.slice(10)}`, // inner whitespace (silently ignored by decoder)
      `${good}!!`, // junk suffix (silently ignored by decoder)
      randomBytes(16).toString("base64"), // canonical but wrong length
    ];
    for (const [i, bad] of badForms.entries()) {
      const payload = join(dir, `snap-${i}.enc.json`);
      const r = runCli(["backup", dbPath, payload, "--key-env", "COORD_KEY"], { COORD_KEY: bad });
      assert.equal(r.status, 3, `bad form ${i} must be refused`);
      assert.equal(existsSync(payload), false); // refused before any file is touched
      assert.ok(!r.stdout.includes(bad)); // raw key material never echoed
    }
    // Canonical form still works end-to-end.
    const payload = join(dir, "snap-good.enc.json");
    const ok = runCli(["backup", dbPath, payload, "--key-env", "COORD_KEY"], { COORD_KEY: good });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(payload), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI: serve validates TLS files (readable + parseable PEM) before preflight; exit 3 config refusal", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-tls-"));
  try {
    const env = { COORD_TOKEN: "phase3-origin-auth-token-0123456789-ABCDEFGH" };
    const serveArgs = (key, cert) => ["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--origin-auth-token-env", "COORD_TOKEN", "--tls-key", key, "--tls-cert", cert];
    // Garbage PEM content: config refusal (exit 3) BEFORE preflight — the
    // nonexistent binary would otherwise produce exit 2. File content is
    // never echoed to stdout.
    const badKey = join(dir, "key.pem");
    const badCert = join(dir, "cert.pem");
    writeFileSync(badKey, "not a pem at all\n");
    writeFileSync(badCert, "also not pem\n");
    let r = runCli(serveArgs(badKey, badCert), env);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /tls/i);
    assert.ok(!r.stdout.includes("not a pem at all"));
    // Missing/unreadable files: stable exit 3, not a runtime exit 1.
    r = runCli(serveArgs(join(dir, "missing-key.pem"), join(dir, "missing-cert.pem")), env);
    assert.equal(r.status, 3);
    assert.match(r.stdout, /tls/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
