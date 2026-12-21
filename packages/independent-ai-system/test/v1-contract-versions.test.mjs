// Supplement #6: contract version registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { listContracts, contractCurrentVersion, isKnownContractVersion, assertContractVersion } from "../src/v1-contract-versions.mjs";
import { LIFECYCLE_VERSION } from "../src/state-machine.mjs";

test("contract registry: kinds listed, currents sane, v1 lifecycle remains known", () => {
  const kinds = listContracts().map((c) => c.kind);
  for (const k of ["taskLifecycle", "escalationPacket", "runManifest", "auditChain", "evidencePack"]) {
    assert.ok(kinds.includes(k), `registry contains ${k}`);
  }
  assert.equal(contractCurrentVersion("taskLifecycle"), LIFECYCLE_VERSION);
  assert.equal(isKnownContractVersion("taskLifecycle", 1), true, "v1 evidence stays verifiable");
  assert.equal(isKnownContractVersion("taskLifecycle", LIFECYCLE_VERSION), true);
  assert.equal(isKnownContractVersion("taskLifecycle", 99), false);
  assert.equal(isKnownContractVersion("nope", 1), false);
  assert.equal(assertContractVersion("taskLifecycle", 1), true);
  assert.throws(() => assertContractVersion("taskLifecycle", 99), { code: "VALIDATION_ERROR" });
  assert.throws(() => contractCurrentVersion("nope"), { code: "VALIDATION_ERROR" });
});
