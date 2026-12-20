// Credential bridge — MASKED borrow of app credentials for the gateway upstream.
// Tests use a SYNTHETIC credential store (fake values, temp DB) — the real app
// credential DB is never touched by the test suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { inspectCredentials, borrowCredential, credentialAuthSource, borrowLiveAdapter, fingerprintValue } from "../src/v1-credential-bridge.mjs";
import { openV1MemoryStore, seedOwnerPrincipal } from "../src/v1-store.mjs";
import { registerProvider, createQuotaBucket } from "../src/v1-gateway.mjs";
import { createFacadeServer, listenFacade } from "../src/v1-facade-server.mjs";
import { issueApiKey } from "../src/v1-api-keys.mjs";
import { defineIdentity } from "../src/v1-identity.mjs";

const NOW = 1_800_000_000_000;
const OWNER = "principal-owner";
const FAKE_VALUE = "fake-secret-value-XYZ-do-not-log";
const ENVELOPE_INNER = "fake-envelope-inner-key-do-not-log";

function makeFakeStore() {
  const d = mkdtempSync(join(tmpdir(), "ioais-creds-"));
  const p = join(d, "creds.db");
  const db = new DatabaseSync(p);
  db.exec(`CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, label TEXT NOT NULL, value TEXT NOT NULL, connector_id TEXT, method_id TEXT, active INTEGER, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL)`);
  db.prepare("INSERT INTO credential VALUES ('cred-1','openrouter-like','My Free Key',?,NULL,NULL,1,?,?)").run(FAKE_VALUE, NOW, NOW);
  db.prepare("INSERT INTO credential VALUES ('cred-2',NULL,'inactive one','fake-secret-2-inactive',NULL,NULL,0,?,?)").run(NOW, NOW);
  // JSON-envelope credential (the app store's real format: {"type":...,"key":...})
  db.prepare("INSERT INTO credential VALUES ('cred-3','groq-like','Envelope Key',?,NULL,NULL,1,?,?)").run(JSON.stringify({ type: "api_key", key: ENVELOPE_INNER }), NOW, NOW);
  db.close();
  return { d, p };
}

test("inspect: metadata only — the value column can never leak (structural)", () => {
  const { d, p } = makeFakeStore();
  try {
    const rows = inspectCredentials({ dbPath: p });
    assert.equal(rows.length, 3);
    const blob = JSON.stringify(rows);
    assert.ok(!blob.includes(FAKE_VALUE), "inspection must never contain secret values");
    assert.ok(!blob.includes("fake-secret-2-inactive"));
    assert.ok(!blob.includes(ENVELOPE_INNER), "inspection must never contain envelope contents");
    const active = rows.find((r) => r.id === "cred-1");
    assert.equal(active.label, "My Free Key");
    assert.equal(active.active, true);
    assert.equal(rows.find((r) => r.id === "cred-2").active, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("borrow: JSON-envelope values are unwrapped to the inner key (app store format)", () => {
  const { d, p } = makeFakeStore();
  try {
    const b = borrowCredential({ dbPath: p, credentialId: "cred-3" });
    assert.equal(b.apiKey, ENVELOPE_INNER, "envelope unwrapped to inner key");
    assert.equal(b.fingerprint, fingerprintValue(ENVELOPE_INNER), "fingerprint computed over the INNER key");
    // raw-value credentials still pass through unchanged
    const raw = borrowCredential({ dbPath: p, credentialId: "cred-1" });
    assert.equal(raw.apiKey, FAKE_VALUE);
    // authSource fingerprints use the unwrapped key too (consistent with sync)
    const src = credentialAuthSource({ dbPath: p, mapping: { "cred-3": "groq" } });
    assert.equal(src.list()[0].keyFingerprint, fingerprintValue(ENVELOPE_INNER));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("borrow: fingerprint = truncated SHA-256; missing → NOT_FOUND; inactive → POLICY_DENIED", () => {
  const { d, p } = makeFakeStore();
  try {
    const b = borrowCredential({ dbPath: p, credentialId: "cred-1" });
    assert.equal(b.credentialId, "cred-1");
    assert.equal(b.apiKey, FAKE_VALUE);
    const expected = createHash("sha256").update(FAKE_VALUE).digest("hex").slice(0, 32);
    assert.equal(b.fingerprint, expected);
    assert.throws(() => borrowCredential({ dbPath: p, credentialId: "cred-missing" }), (e) => e.code === "NOT_FOUND");
    assert.throws(() => borrowCredential({ dbPath: p, credentialId: "cred-2" }), (e) => e.code === "POLICY_DENIED");
    assert.throws(() => borrowCredential({ dbPath: "/nonexistent/db.sqlite", credentialId: "x" }), (e) => e.code === "NOT_CONFIGURED");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("authSource: operator-declared mapping only; inactive excluded; values never leave", () => {
  const { d, p } = makeFakeStore();
  try {
    const src = credentialAuthSource({ dbPath: p, mapping: { "cred-1": "groq", "cred-2": "openrouter", "cred-gone": "groq" } });
    const list = src.list();
    assert.equal(list.length, 1, "only active+present credentials yield entries");
    assert.equal(list[0].providerId, "groq");
    assert.equal(list[0].keyFingerprint, fingerprintValue(FAKE_VALUE));
    assert.ok(!JSON.stringify(list).includes(FAKE_VALUE), "authSource entries carry fingerprints, never values");
    assert.throws(() => credentialAuthSource({ dbPath: p, mapping: "not-an-object" }), (e) => e.code === "VALIDATION_ERROR");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("borrowLiveAdapter: builds a fail-closed live adapter; meta carries NO secret", async () => {
  const { d, p } = makeFakeStore();
  try {
    let seenAuth = null;
    const fetchImpl = async (url, opts) => {
      seenAuth = opts.headers.authorization;
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "hello from borrowed key" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 4 } }) };
    };
    const { adapter, meta } = borrowLiveAdapter({ dbPath: p, credentialId: "cred-1", providerId: "groq", baseUrl: "https://fake.test/v1", model: "fake-model", zeroCostVerified: true, fetchImpl });
    assert.equal(meta.providerId, "groq");
    assert.equal(meta.fingerprint, fingerprintValue(FAKE_VALUE));
    assert.ok(!JSON.stringify(meta).includes(FAKE_VALUE), "meta must not carry the secret");
    const out = await adapter.dispatch({ prompt: "hi" });
    assert.equal(out.output, "hello from borrowed key");
    assert.equal(seenAuth, `Bearer ${FAKE_VALUE}`, "adapter uses the borrowed key for the upstream call");
    assert.ok(!JSON.stringify(out).includes(FAKE_VALUE), "response/provenance never echoes the key");
    // zeroCostVerified=false → gateway-level $0 fail-closed (adapter reports non-zero-cost assertion)
    const strict = borrowLiveAdapter({ dbPath: p, credentialId: "cred-1", providerId: "groq", baseUrl: "https://fake.test/v1", model: "m", fetchImpl });
    const out2 = await strict.adapter.dispatch({ prompt: "hi" });
    assert.equal(out2.usage.cost_must_be_zero, false, "unattested → fails closed at the gateway ($0 policy)");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("end-to-end: borrowed credential powers the facade gateway (synthetic store, injected fetch)", async () => {
  const { d, p } = makeFakeStore();
  try {
    const { db } = openV1MemoryStore();
    seedOwnerPrincipal(db, { principalId: OWNER, now: NOW });
    defineIdentity(db, { identityKey: "aetherx", name: "AétherX", persona: { tone: "honest" }, systemPromptTemplate: "You are {{name}}.", allowedCapabilities: ["text"], actor: OWNER, now: NOW });
    registerProvider(db, { providerId: "groq", freeStatus: "verified_free_no_card", regions: ["global"], dataClasses: ["D0_PUBLIC", "D1_INTERNAL"], capabilities: ["text"], models: [{ modelId: "fake-model", capabilities: ["text"], dataClassMax: "INTERNAL" }], termsDigest: "td", evidenceRef: "EV", checkedAt: NOW, expiresAt: NOW + 86_400_000, now: NOW });
    // model-specific bucket: the live adapter carries modelId "fake-model", so
    // eligibility looks up the bucket by that model (not "*")
    createQuotaBucket(db, { providerId: "groq", modelId: "fake-model", resetAt: NOW + 86_400_000, limit: 100, now: NOW });
    const key = issueApiKey(db, { name: "e2e", actor: OWNER, now: NOW });
    const { adapter } = borrowLiveAdapter({
      dbPath: p, credentialId: "cred-1", providerId: "groq", baseUrl: "https://fake.test/v1", model: "fake-model", zeroCostVerified: true,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "gateway via borrowed key" }, finish_reason: "stop" }], usage: { prompt_tokens: 2, completion_tokens: 3 } }) }),
    });
    const server = createFacadeServer({ db, adapters: { groq: adapter }, identityKey: "aetherx" });
    const { port } = await listenFacade(server, 0);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key.key}` }, body: JSON.stringify({ model: "aetherx-smart", messages: [{ role: "user", content: "hi" }] }) });
      assert.equal(res.status, 200);
      const j = await res.json();
      assert.equal(j.choices[0].message.content, "gateway via borrowed key");
      assert.ok(!JSON.stringify(j).includes(FAKE_VALUE), "no secret anywhere in the HTTP response");
    } finally { server.close(); }
    db.close?.();
  } finally { rmSync(d, { recursive: true, force: true }); }
});
