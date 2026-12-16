import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { ExternalAdapter, missingExternalGates, EXTERNAL_GATES } from "../src/external-adapter.mjs";
import { buildEvidencePack, verifyEvidencePack, renderEvidencePackMarkdown } from "../src/evidence-pack.mjs";
import { ensureKeyPair } from "../src/checkpoints.mjs";
import { openLedger } from "../src/ledger.mjs";
import { runTierA } from "../src/benchmarks.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";

function setup() {
  const d = mkdtempSync(join(tmpdir(), "ioais-p1011-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  return { d, store };
}

test("Phase 10: external profile BLOCKED without all Session-1/U4/owner gates; refuses even when attested (no fake wire)", async () => {
  const { d, store } = setup();
  const lease = { taskId: "t", leaseId: "l", fencingEpoch: 1, workerId: "w", attemptId: "a" };
  const bare = new ExternalAdapter(store, {});
  await assert.rejects(bare.dispatch(lease, {}, "k-x1"), (e) => e.code === "BLOCKED_EXTERNAL_PROFILE");
  const caps = await bare.capabilities();
  assert.equal(caps.profiles[0], "external-blocked");
  assert.deepEqual(caps.external.missingGates, EXTERNAL_GATES);
  const endpointOnly = new ExternalAdapter(store, { endpoint: "http://127.0.0.1:9" });
  await assert.rejects(endpointOnly.dispatch(lease, {}, "k-x2"), (e) => e.code === "BLOCKED_EXTERNAL_PROFILE" && /session1_g2/.test(e.message));
  assert.deepEqual(missingExternalGates({ session1_g2_linux_node: true }), EXTERNAL_GATES.slice(1));
  const allGates = new ExternalAdapter(store, { endpoint: "http://127.0.0.1:9", gates: Object.fromEntries(EXTERNAL_GATES.map((g) => [g, true])) });
  await assert.rejects(allGates.dispatch(lease, {}, "k-x3"), (e) => e.code === "BLOCKED_EXTERNAL_PROFILE" && /intentionally absent/.test(e.message));
  const probe = await endpointOnly.detectServer();
  assert.equal(probe.reachable, false); // fail-closed probe, no crash
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("Phase 11: evidence pack signs, verifies, lists BLOCKED items honestly, tamper-evident", () => {
  const { d, store } = setup();
  seedVerifiedProviders(store.db);
  runTierA(store.db, { suite: "tierA-pack", trials: 5 });
  const ledger = openLedger(join(d, "ledger.db"));
  const keys = ensureKeyPair(join(d, "keys"));
  const pack = buildEvidencePack({
    store, ledger, keys, tierASuite: "tierA-pack",
    testSummary: { provided: true, tests: 10, pass: 10, fail: 0, note: "synthetic summary injected by unit test (not a suite claim)" },
  });
  assert.ok(pack.signature);
  assert.equal(verifyEvidencePack(pack, keys.publicKey), true);
  assert.equal(pack.integrity.ok, true);
  assert.equal(pack.auditChain.ok, true);
  assert.equal(pack.tierA.overall.mean, 1);
  assert.ok(pack.blocked.some((b) => b.status === "BLOCKED" && /production/.test(b.item)));
  const md = renderEvidencePackMarkdown(pack);
  assert.match(md, /BLOCKED/);
  assert.match(md, /10\/10 pass/);
  const tampered = JSON.parse(JSON.stringify(pack));
  tampered.counts.ioais_tasks = 999;
  assert.equal(verifyEvidencePack(tampered, keys.publicKey), false);
  ledger.close(); store.close(); rmSync(d, { recursive: true, force: true });
});

test("Phase 11: pack without test summary says NOT SUPPLIED (never invents green)", () => {
  const { d, store } = setup();
  const pack = buildEvidencePack({ store, testSummary: null });
  assert.equal(pack.testSummary.provided, false);
  assert.match(renderEvidencePackMarkdown(pack), /NOT SUPPLIED/);
  assert.equal(pack.signature, null);
  store.close(); rmSync(d, { recursive: true, force: true });
});
