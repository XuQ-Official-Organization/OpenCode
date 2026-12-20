// Providers catalog + discovery (WS-02/WS-04). L2: pure functions, injected
// doubles only, no external calls, no account creation, no credentials.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDER_CATALOG, assignableCatalogEntries, createProviderRecord,
  discoverProviderRecords, isFreeClassAssignable, EVIDENCE_LEVELS,
  PROVIDER_CAPABILITIES,
} from "../src/providers.mjs";

const T = 1_700_000_000_000;

// ---------- catalog ----------

test("providers catalog: every entry has required fields and assignable free class", () => {
  assert.ok(Array.isArray(PROVIDER_CATALOG) && PROVIDER_CATALOG.length > 0);
  for (const e of PROVIDER_CATALOG) {
    assert.ok(typeof e.id === "string" && e.id.length > 0, `missing id: ${JSON.stringify(e)}`);
    assert.ok(typeof e.name === "string" && e.name.length > 0);
    assert.ok(typeof e.signupUrl === "string" && e.signupUrl.length > 0);
    assert.equal(typeof e.cardRequired, "boolean");
    assert.equal(typeof e.trialCredits, "boolean");
    assert.ok(Array.isArray(e.regions) && e.regions.length > 0);
    assert.ok(typeof e.freeClass === "string" && e.freeClass.length === 1);
    assert.ok(e.capabilities instanceof Set && e.capabilities.size > 0);
    assert.ok(typeof e.documentedLimits === "string" && e.documentedLimits.length > 0);
    assert.ok(["never", "idle-spin-down", "idle-sleep", "idle-pause", "scale-to-zero", "unknown"].includes(e.sleepBehavior));
    assert.ok(EVIDENCE_LEVELS.has(e.evidenceLevel));
    // No card-required or trial-credit provider may be in the assignable subset.
    if (e.cardRequired || e.trialCredits) assert.ok(/^[EI]$/.test(e.freeClass) || e.freeClass === "Z", `card/trial provider ${e.id} should not be assignable`);
  }
});

test("providers catalog: Deplexo Free is an unverified always-on candidate with strict resource caveats", () => {
  const deplexo = PROVIDER_CATALOG.find((e) => e.id === "deplexo.com");
  assert.ok(deplexo);
  assert.equal(deplexo.cardRequired, false);
  assert.equal(deplexo.trialCredits, false);
  assert.equal(deplexo.freeClass, "B");
  assert.equal(deplexo.sleepBehavior, "never");
  assert.equal(deplexo.availability, "paused-new-purchases");
  assert.ok(deplexo.capabilities.has("longLivedDaemon"));
  assert.ok(deplexo.capabilities.has("persistentDisk"));
  assert.ok(deplexo.capabilities.has("noSleep"));
  assert.match(deplexo.documentedLimits, /128 MB RAM/i);
  assert.match(deplexo.documentedLimits, /250 MB app data disk/i);
  assert.match(deplexo.notes, /may be insufficient.*OpenCode runtime/i);
  const record = createProviderRecord(deplexo);
  assert.equal(record.qualification, "UNVERIFIED");
  assert.equal(record.availability, "paused-new-purchases");
});

test("providers catalog: Render Free is temporary ingress only, never persistent daemon compute", () => {
  const render = PROVIDER_CATALOG.find((e) => e.id === "render.com");
  assert.ok(render);
  assert.deepEqual([...render.capabilities], ["webhookIngress"]);
  assert.equal(render.sleepBehavior, "idle-spin-down");
  assert.equal(render.cardRequired, false);
  assert.equal(render.trialCredits, false);
  assert.match(render.notes, /NOT qualified.*daemon.*worker.*writer.*standby.*recovery.*backup/i);
});

test("providers catalog: Railway Free is card-free but sleep-limited and temporary", () => {
  const railway = PROVIDER_CATALOG.find((e) => e.id === "railway.app");
  assert.ok(railway);
  assert.equal(railway.cardRequired, false);
  assert.equal(railway.trialCredits, false);
  assert.equal(railway.freeClass, "B");
  assert.equal(railway.sleepBehavior, "idle-sleep");
  assert.ok(railway.capabilities.has("persistentDisk"));
  assert.ok(!railway.capabilities.has("longLivedDaemon"));
  assert.match(railway.documentedLimits, /\$5 monthly usage credit/i);
  assert.match(railway.notes, /NOT qualified.*continuous 24\/7 writer\/standby/i);
});

test("providers catalog: Koyeb Free is not pre-qualified as daemon or recovery compute", () => {
  const koyeb = PROVIDER_CATALOG.find((e) => e.id === "koyeb.com");
  assert.ok(koyeb);
  assert.ok(!koyeb.capabilities.has("longLivedDaemon"));
  assert.ok(!koyeb.capabilities.has("persistentDisk"));
  assert.equal(koyeb.sleepBehavior, "unknown");
  assert.match(koyeb.notes, /Do not qualify.*writer.*standby.*recovery.*worker/i);
});

test("providers catalog: cloudflare excluded R2 note present, card-free D1 entry exists", () => {
  const cf = PROVIDER_CATALOG.find((e) => e.id === "cloudflare.com");
  assert.ok(cf, "cloudflare.com catalog entry must exist");
  assert.equal(cf.cardRequired, false);
  assert.ok(cf.notes.includes("R2"), "cloudflare entry must note R2 exclusion");
  assert.ok(cf.capabilities.has("sqlDatabase") || cf.capabilities.has("webhookIngress"));
});

test("providers catalog: no provider claims 24/7 availability", () => {
  for (const e of PROVIDER_CATALOG) {
    assert.notEqual(e.sleepBehavior, "never-24x7-guaranteed", `${e.id} must not claim 24/7`);
    // evidenceLevel must not be L4+ (no live verification claimed)
    assert.ok(!["L4", "L5", "L6"].includes(e.evidenceLevel), `${e.id} evidence must not claim live verification`);
  }
});

// ---------- assignable catalog entries ----------

test("assignableCatalogEntries: excludes card-required and trial-credit providers", () => {
  const entries = assignableCatalogEntries();
  assert.ok(entries.length > 0);
  for (const e of entries) {
    assert.equal(e.cardRequired, false);
    assert.equal(e.trialCredits, false);
    assert.ok(/^[A-D]$/.test(e.freeClass), `${e.id} freeClass ${e.freeClass} must be assignable A-D`);
  }
  // Render and Koyeb (card-free) should appear; any card-required provider must not.
  const ids = entries.map((e) => e.id);
  assert.ok(ids.includes("render.com") || ids.includes("koyeb.com"), "at least one known card-free compute provider should be assignable");
});

test("assignableCatalogEntries: structurally rejects every forbidden or unknown class", () => {
  const synthetic = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "Z"].map((freeClass) => ({
    id: freeClass, freeClass, cardRequired: false, trialCredits: false,
  }));
  assert.deepEqual(assignableCatalogEntries(synthetic).map((e) => e.freeClass), ["A", "B", "C", "D"]);
  assert.deepEqual(assignableCatalogEntries(null), []);
});

test("assignableCatalogEntries: excludes forbidden free classes E/G/H/I", () => {
  const entries = assignableCatalogEntries();
  for (const e of entries) {
    assert.ok(!/^[EGHI]$/.test(e.freeClass), `${e.id} forbidden free class ${e.freeClass} must be excluded`);
  }
});

// ---------- createProviderRecord ----------

test("createProviderRecord: builds registry-shaped record from catalog entry", () => {
  const entry = PROVIDER_CATALOG.find((e) => e.id === "render.com");
  assert.ok(entry);
  const rec = createProviderRecord(entry, {
    account: "acc-a", region: "us-west-1", hostId: "host-1",
    networkPath: "net-a", storageSystem: "store-a", controlPlane: "cp-a",
    upstreamDependencies: [],
  });
  assert.equal(rec.id, "render.com");
  assert.equal(rec.account, "acc-a");
  assert.equal(rec.region, "us-west-1");
  assert.equal(rec.hostId, "host-1");
  assert.equal(rec.qualification, "UNVERIFIED");
  assert.equal(rec.freeClass, "B");
  assert.ok(rec.capabilities instanceof Set);
  assert.ok(rec.capabilities.has("webhookIngress"));
  assert.ok(!rec.capabilities.has("longLivedDaemon"));
  assert.ok(!rec.capabilities.has("persistentDisk"));
  assert.equal(rec.catalogId, "render.com");
  assert.equal(rec.cardRequired, false);
  assert.equal(rec.trialCredits, false);
});

test("createProviderRecord: overrides win for id/qualification/freeClass", () => {
  const entry = PROVIDER_CATALOG.find((e) => e.id === "render.com");
  const rec = createProviderRecord(entry, {}, { id: "render-custom", qualification: "CONDITIONALLY QUALIFIED", freeClass: "A" });
  assert.equal(rec.id, "render-custom");
  assert.equal(rec.qualification, "CONDITIONALLY QUALIFIED");
  assert.equal(rec.freeClass, "A");
  // catalogId still reflects the source catalog entry.
  assert.equal(rec.catalogId, "render.com");
});

test("createProviderRecord: rejects missing entry", () => {
  assert.throws(() => createProviderRecord(null), TypeError);
  assert.throws(() => createProviderRecord({}), TypeError);
});

// ---------- discoverProviderRecords ----------

test("discoverProviderRecords: returns UNVERIFIED records with empty failure-domain evidence", () => {
  const recs = discoverProviderRecords();
  assert.ok(recs.length > 0);
  for (const r of recs) {
    assert.equal(r.qualification, "UNVERIFIED");
    // Empty failure-domain evidence => not counted as independent until supplied.
    assert.equal(r.account, "");
    assert.equal(r.region, "");
    assert.equal(r.hostId, "");
    assert.equal(r.networkPath, "");
    assert.equal(r.storageSystem, "");
    assert.equal(r.controlPlane, "");
    assert.deepEqual(r.upstreamDependencies, []);
  }
});

// ---------- isFreeClassAssignable ----------

test("isFreeClassAssignable: A-D assignable, E-I not", () => {
  assert.equal(isFreeClassAssignable("A"), true);
  assert.equal(isFreeClassAssignable("B"), true);
  assert.equal(isFreeClassAssignable("C"), true);
  assert.equal(isFreeClassAssignable("D"), true);
  assert.equal(isFreeClassAssignable("E"), false);
  assert.equal(isFreeClassAssignable("G"), false);
  assert.equal(isFreeClassAssignable("H"), false);
  assert.equal(isFreeClassAssignable("I"), false);
  assert.equal(isFreeClassAssignable("Z"), false);
  assert.equal(isFreeClassAssignable(null), false);
  assert.equal(isFreeClassAssignable(undefined), false);
});