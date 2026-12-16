import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { detectSharedInfrastructure, recordIndependenceEvidence, verifyIndependenceClaim } from "../src/independence-detection.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-indep-"));
  const store = openStore({ primaryPath: join(d, "p.db") });
  return { d, store };
}

test("shared provider account detected as critical signal", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-a", "Domain A", "model", "openrouter", "openai", now);
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-b", "Domain B", "model", "openrouter", "anthropic", now);
  const result = detectSharedInfrastructure(store.db, "dom-a", "dom-b");
  assert.equal(result.independent, false);
  assert.equal(result.independenceLevel, "NOT_INDEPENDENT");
  assert.equal(result.sharedSignals.length, 1);
  assert.equal(result.sharedSignals[0].type, "shared_provider_account");
  assert.equal(result.sharedSignals[0].severity, "critical");
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("shared upstream vendor detected as high severity", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-x", "X", "model", "groq", "openai", now);
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-y", "Y", "model", "openrouter", "openai", now);
  const result = detectSharedInfrastructure(store.db, "dom-x", "dom-y");
  assert.equal(result.independent, false);
  assert.equal(result.independenceLevel, "PARTIALLY_INDEPENDENT");
  assert.equal(result.sharedSignals[0].type, "shared_upstream_vendor");
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("truly independent domains (no shared signals)", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,infra_region,updated_at) VALUES (?,?,?,?,?,?,?)").run("dom-p", "P", "model", "groq", "openai", "us-west", now);
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,infra_region,updated_at) VALUES (?,?,?,?,?,?,?)").run("dom-q", "Q", "model", "cloudflare", "meta", "eu-central", now);
  const result = detectSharedInfrastructure(store.db, "dom-p", "dom-q");
  assert.equal(result.independent, true);
  assert.equal(result.independenceLevel, "INDEPENDENT");
  assert.equal(result.sharedSignals.length, 0);
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("independence evidence recording and verification", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-ev1", "EV1", "model", "groq", "openai", now);
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-ev2", "EV2", "model", "cloudflare", "meta", now);
  recordIndependenceEvidence(store.db, "dom-ev1", { type: "provider_terms", sourceUri: "https://groq.com/terms", confidence: "high" }, now);
  recordIndependenceEvidence(store.db, "dom-ev2", { type: "provider_terms", sourceUri: "https://cloudflare.com/terms", confidence: "high" }, now);
  const result = verifyIndependenceClaim(store.db, "dom-ev1", "dom-ev2", "verifier-1");
  assert.equal(result.verified, true);
  assert.equal(result.evidenceCountA, 1);
  assert.equal(result.evidenceCountB, 1);
  assert.equal(result.claim, "INDEPENDENT");
  store.close();
  rmSync(d, { recursive: true, force: true });
});

test("independence claim without evidence is not verified", () => {
  const { d, store } = setup();
  const now = Date.now();
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-no1", "NO1", "model", "groq", "openai", now);
  store.db.prepare("INSERT INTO ioais_independence_domains(id,label,basis,provider_id,upstream_vendor,updated_at) VALUES (?,?,?,?,?,?)").run("dom-no2", "NO2", "model", "cloudflare", "meta", now);
  const result = verifyIndependenceClaim(store.db, "dom-no1", "dom-no2", "verifier-1");
  assert.equal(result.verified, false);
  assert.equal(result.evidenceCountA, 0);
  assert.equal(result.evidenceCountB, 0);
  assert.match(result.reason, /insufficient evidence/);
  store.close();
  rmSync(d, { recursive: true, force: true });
});
