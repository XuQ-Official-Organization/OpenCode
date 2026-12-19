import test from "node:test";
import assert from "node:assert/strict";
import { createD1Adapter, D1AdapterError } from "../src/adapters/cloudflare-d1.mjs";
import { createR2Adapter, signR2Request, R2AdapterError } from "../src/adapters/cloudflare-r2.mjs";

// NOTE (evidence honesty): fetchImpl doubles below verify request shaping,
// auth propagation, and error normalization. They are NOT provider tests;
// LEVEL 3 requires real Cloudflare credentials (G3-gated).

test("D1 adapter: query sends bearer auth + sql/params; returns results/meta.changes", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true, status: 200,
      json: async () => ({ success: true, result: [{ results: [{ id: 1 }], meta: { changes: 1, rows_read: 1 } }] }),
    };
  };
  const d1 = createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", fetchImpl: fakeFetch });
  const r = await d1.query("UPDATE t SET x=? WHERE id=?", [5, 1]);
  assert.equal(r.meta.changes, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /accounts\/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\/d1\/database\/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb\/query$/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-token-value-0123456789");
  assert.deepEqual(JSON.parse(calls[0].init.body), { sql: "UPDATE t SET x=? WHERE id=?", params: [5, 1] });
});

test("D1 adapter: batch posts array payload; API errors normalize to D1AdapterError kinds", async () => {
  const bodies = [];
  const fakeFetch = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return {
      ok: false, status: 429,
      json: async () => ({ success: false, errors: [{ message: "rate limit exceeded: too many requests" }] }),
    };
  };
  const d1 = createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", fetchImpl: fakeFetch, timeoutMs: 1000 });
  await assert.rejects(
    () => d1.batch([{ sql: "INSERT INTO t VALUES (1)" }]),
    (e) => e instanceof D1AdapterError && e.kind === "QUOTA_EXHAUSTED",
  );
  assert.ok(Array.isArray(bodies[0]));

  // idempotent health retries transient failures, then surfaces final error
  let n = 0;
  const flaky = async () => { n++; throw new Error("connect ECONNREFUSED"); };
  const d1b = createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", fetchImpl: flaky, timeoutMs: 1000 });
  await assert.rejects(() => d1b.health(), (e) => e instanceof D1AdapterError && e.kind === "NETWORK");
  assert.equal(n, 3); // 1 + 2 retries (idempotent only)
});

test("D1 adapter: missing credentials refused at construction (no silent default)", () => {
  assert.throws(() => createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }), TypeError);
  assert.throws(() => createD1Adapter({ apiToken: "t" }), TypeError);
  assert.throws(() => createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", timeoutMs: 0 }), TypeError);
  assert.throws(() => createD1Adapter({ accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", baseUrl: "http://api.cloudflare.com/client/v4" }), TypeError);
});

test("R2 SigV4 signer: deterministic signature, canonical format for fixed inputs", () => {
  const now = new Date("2026-12-15T00:00:00.000Z");
  const args = {
    method: "PUT",
    url: "https://acc123.r2.cloudflarestorage.com/backups/snap-1.enc",
    body: Buffer.from("ciphertext"),
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "secretsecretsecret",
    now,
  };
  const a = signR2Request(args);
  const b = signR2Request(args);
  assert.equal(a.signature, b.signature); // deterministic for fixed inputs/clock
  assert.match(a.signature, /^[a-f0-9]{64}$/);
  assert.match(a.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261215\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=/);
  assert.equal(a.headers["x-amz-date"], "20261215T000000Z");
});

test("R2 SigV4: canonical request pins special-character key encoding and payload hash (§7 B8)", async () => {
  // Drive the adapter with a hostile key shape and capture what was signed.
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, headers: new Map(), text: async () => "" };
  };
  const r2 = createR2Adapter({ accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", fetchImpl: fakeFetch });
  await r2.putObject("dir a/b+c!d'e(f)*g.enc", Buffer.from("ciphertext"));
  const url = seen[0].url;
  // Space, +, !, ', (, ) must be percent-encoded; "/" separators preserved.
  assert.match(url, /\/backups\/dir%20a\/b%2Bc%21d%27e%28f%29%2Ag\.enc$/);
  // Recompute the canonical-request shape from the actual request URL/headers.
  const signed = signR2Request({ method: "PUT", url, body: Buffer.from("ciphertext"), accessKeyId: "AK", secretAccessKey: "SK", now: new Date(seen[0].init.headers["x-amz-date"].replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6.000Z")) });
  assert.equal(signed.canonicalRequest.split("\n")[1], new URL(url).pathname);
  assert.match(signed.canonicalRequest, /x-amz-content-sha256:[a-f0-9]{64}/);
  assert.equal(signed.headers.Authorization.includes("SignedHeaders=host;x-amz-content-sha256;x-amz-date"), true);
  // sha256("ciphertext") payload hash is the canonical request's last line.
  const { createHash } = await import("node:crypto");
  assert.equal(signed.canonicalRequest.split("\n").at(-1), createHash("sha256").update("ciphertext").digest("hex"));
});

test("R2 adapter: PUT signs and sends bytes; 404 GET maps to null; errors typed", async () => {
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, method: init.method, hasAuth: Boolean(init.headers.Authorization), bodyLen: init.body?.length ?? 0 });
    if (init.method === "PUT") return { ok: true, status: 200, headers: new Map(), text: async () => "" };
    if (init.method === "GET") return { ok: false, status: 404, headers: new Map(), text: async () => "not found", arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: false, status: 403, headers: new Map(), text: async () => "forbidden signature mismatch" };
  };
  const r2 = createR2Adapter({ accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", fetchImpl: fakeFetch });
  const put = await r2.putObject("snap-1.enc", Buffer.from("ciphertext"));
  assert.equal(put.ok, true);
  assert.equal(await r2.getObject("missing.enc"), null);
  await assert.rejects(() => r2.deleteObject("x"), (e) => e instanceof R2AdapterError);
  assert.ok(seen.every((s) => s.hasAuth));
  assert.match(seen[0].url, /acc123\.r2\.cloudflarestorage\.com\/backups\/snap-1\.enc$/);
});

test("R2 adapter: missing credentials refused at construction", () => {
  assert.throws(() => createR2Adapter({ accountId: "a", bucket: "b" }), TypeError);
  assert.throws(() => createR2Adapter({ accountId: "a", bucket: "b", accessKeyId: "AK", secretAccessKey: "SK", timeoutMs: Number.NaN }), TypeError);
});

test("R2 SigV4: canonical query string sorted by encoded name/value (§5.5)", () => {
  const signed = signR2Request({
    method: "GET",
    url: "https://acc123.r2.cloudflarestorage.com/backups/snap.enc?b=2&a=sp ace&a=0&c=&d=%2F",
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "secretsecretsecret",
    now: new Date("2026-12-15T00:00:00.000Z"),
  });
  const queryLine = signed.canonicalRequest.split("\n")[2];
  assert.equal(queryLine, "a=0&a=sp%20ace&b=2&c=&d=%2F");
});

test("R2 adapter: malformed object keys refused before any fetch (§5.5)", async () => {
  let calls = 0;
  const fakeFetch = async () => { calls++; return { ok: true, status: 200, headers: new Map(), text: async () => "" }; };
  const r2 = createR2Adapter({ accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", fetchImpl: fakeFetch, retryBaseDelayMs: 0 });
  for (const bad of ["", "/abs.enc", "a//b.enc", "a/./b.enc", "a/../b.enc", "trailing/", 42, null]) {
    await assert.rejects(() => r2.putObject(bad, Buffer.from("x")), TypeError);
    await assert.rejects(() => r2.getObject(bad), TypeError);
  }
  assert.equal(calls, 0); // normalization can never silently retarget a key
  assert.throws(() => createR2Adapter({ accountId: "a", bucket: "b", accessKeyId: "AK", secretAccessKey: "SK", retryBaseDelayMs: -1 }), TypeError);
});

test("R2 adapter: bounded idempotent retry — network/503 retried, 4xx never, exhaustion typed (§5.5)", async () => {
  const mk = (fetchImpl) => createR2Adapter({ accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", fetchImpl, retryBaseDelayMs: 0 });
  const okRes = () => ({ ok: true, status: 200, headers: new Map(), text: async () => "" });
  // Network failure twice, then success -> ok after 3 attempts.
  let n1 = 0;
  const flakyNet = mk(async () => { n1++; if (n1 < 3) throw new Error("ECONNRESET"); return okRes(); });
  assert.equal((await flakyNet.putObject("snap.enc", Buffer.from("x"))).ok, true);
  assert.equal(n1, 3);
  // 503 once, then success -> retried.
  let n2 = 0;
  const flaky503 = mk(async () => { n2++; return n2 === 1 ? { ok: false, status: 503, headers: new Map(), text: async () => "slow down" } : okRes(); });
  assert.equal((await flaky503.putObject("snap.enc", Buffer.from("x"))).ok, true);
  assert.equal(n2, 2);
  // 403 -> never retried.
  let n3 = 0;
  const forbidden = mk(async () => { n3++; return { ok: false, status: 403, headers: new Map(), text: async () => "nope" }; });
  await assert.rejects(() => forbidden.putObject("snap.enc", Buffer.from("x")), (e) => e instanceof R2AdapterError && e.status === 403);
  assert.equal(n3, 1);
  // Persistent network failure -> exactly 3 attempts, typed error.
  let n4 = 0;
  const dead = mk(async () => { n4++; throw new Error("ENOTFOUND"); });
  await assert.rejects(() => dead.getObject("snap.enc"), (e) => e instanceof R2AdapterError && /network error/.test(e.message));
  assert.equal(n4, 3);
});

test("adapters: upstream error text and retained causes are secret-redacted before surfacing", async () => {
  // D1: provider-controlled errors[0].message must never carry secrets through.
  const d1 = createD1Adapter({
    accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", timeoutMs: 1000,
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ success: false, errors: [{ message: "upstream rejected Bearer fakeD1SecretValue7 api_key=fakeD1ApiKeyValue7" }] }) }),
  });
  await assert.rejects(
    () => d1.query("SELECT 1"),
    (e) => e instanceof D1AdapterError && !e.message.includes("fakeD1SecretValue7") && !e.message.includes("fakeD1ApiKeyValue7"),
  );
  // D1 network path: thrown message AND retained cause are both redacted.
  const d1net = createD1Adapter({
    accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: "test-token-value-0123456789", timeoutMs: 1000,
    fetchImpl: async () => { throw new Error("dial failed token=fakeD1NetSecret7"); },
  });
  await assert.rejects(
    () => d1net.query("SELECT 1"),
    (e) => e instanceof D1AdapterError && !e.message.includes("fakeD1NetSecret7") && !String(e.cause?.message ?? "").includes("fakeD1NetSecret7"),
  );
  // R2: upstream response body text (echoed SigV4 material) is redacted.
  const r2body = createR2Adapter({
    accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", retryBaseDelayMs: 0,
    fetchImpl: async () => ({ ok: false, status: 403, headers: new Map(), text: async () => "denied Signature=fakeR2SignatureValue7 Credential=fakeR2CredValue7/x" }),
  });
  await assert.rejects(
    () => r2body.deleteObject("x"),
    (e) => e instanceof R2AdapterError && !e.message.includes("fakeR2SignatureValue7") && !e.message.includes("fakeR2CredValue7"),
  );
  // R2 network path: fetch error text is redacted in the surfaced message.
  const r2net = createR2Adapter({
    accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", retryBaseDelayMs: 0,
    fetchImpl: async () => { throw new Error("connection reset Bearer fakeR2NetSecret7"); },
  });
  await assert.rejects(
    () => r2net.getObject("snap.enc"),
    (e) => e instanceof R2AdapterError && !e.message.includes("fakeR2NetSecret7"),
  );
});

test("R2 adapter: timeout abort is distinguished from network error (§5.5)", async () => {
  const hanging = (_url, init) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
  const r2 = createR2Adapter({ accountId: "acc123", bucket: "backups", accessKeyId: "AK", secretAccessKey: "SK", fetchImpl: hanging, timeoutMs: 20, retryBaseDelayMs: 0 });
  await assert.rejects(() => r2.getObject("snap.enc"), (e) => e instanceof R2AdapterError && /timeout after 20ms/.test(e.message));
});


test("D1 adapter: Cloudflare account/database identifiers and token endpoint are pinned", () => {
  const token = "test-token-value-0123456789";
  const valid = { accountId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", databaseId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", apiToken: token };
  assert.throws(() => createD1Adapter({ ...valid, accountId: "attacker.example" }), /accountId/);
  assert.throws(() => createD1Adapter({ ...valid, databaseId: "../other-db" }), /databaseId/);
  assert.throws(() => createD1Adapter({ ...valid, apiToken: "short" }), /apiToken/);
  assert.throws(() => createD1Adapter({ ...valid, baseUrl: "https://attacker.example/client/v4" }), /Cloudflare API endpoint/);
  assert.throws(() => createD1Adapter({ ...valid, baseUrl: "http://127.0.0.1:8787/client/v4" }), /Cloudflare API endpoint/);
  assert.throws(() => createD1Adapter({ ...valid, baseUrl: "https://user:pass@api.cloudflare.com/client/v4" }), /Cloudflare API endpoint/);
});
