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
  const d1 = createD1Adapter({ accountId: "acc1", databaseId: "db1", apiToken: "secret-token", fetchImpl: fakeFetch });
  const r = await d1.query("UPDATE t SET x=? WHERE id=?", [5, 1]);
  assert.equal(r.meta.changes, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /accounts\/acc1\/d1\/database\/db1\/query$/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer secret-token");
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
  const d1 = createD1Adapter({ accountId: "a", databaseId: "d", apiToken: "t", fetchImpl: fakeFetch, timeoutMs: 1000 });
  await assert.rejects(
    () => d1.batch([{ sql: "INSERT INTO t VALUES (1)" }]),
    (e) => e instanceof D1AdapterError && e.kind === "QUOTA_EXHAUSTED",
  );
  assert.ok(Array.isArray(bodies[0]));

  // idempotent health retries transient failures, then surfaces final error
  let n = 0;
  const flaky = async () => { n++; throw new Error("connect ECONNREFUSED"); };
  const d1b = createD1Adapter({ accountId: "a", databaseId: "d", apiToken: "t", fetchImpl: flaky, timeoutMs: 1000 });
  await assert.rejects(() => d1b.health(), (e) => e instanceof D1AdapterError && e.kind === "NETWORK");
  assert.equal(n, 3); // 1 + 2 retries (idempotent only)
});

test("D1 adapter: missing credentials refused at construction (no silent default)", () => {
  assert.throws(() => createD1Adapter({ accountId: "a", databaseId: "d" }), TypeError);
  assert.throws(() => createD1Adapter({ apiToken: "t" }), TypeError);
  assert.throws(() => createD1Adapter({ accountId: "a", databaseId: "d", apiToken: "t", timeoutMs: 0 }), TypeError);
  assert.throws(() => createD1Adapter({ accountId: "a", databaseId: "d", apiToken: "t", baseUrl: "http://api.cloudflare.com/client/v4" }), TypeError);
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
