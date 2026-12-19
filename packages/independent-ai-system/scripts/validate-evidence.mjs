#!/usr/bin/env node
// validate-evidence.mjs — validate all generated evidence artifacts via validateEvidenceArtifact.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { v1Error, scanSecretsV1 } from "../src/contracts.mjs";
import { validateEvidenceArtifact } from "../src/v1-ops.mjs";

const caseIds = JSON.parse(readFileSync("/data/tmp/opencode/s2/results.json", "utf8")).map(r => r.caseId);
const cases = JSON.parse(readFileSync("/data/tmp/opencode/s2/target-cases.json", "utf8"));
const evidenceIds = new Set(cases.map(c => c.ev));
const dir = "/data/tmp/opencode/s2/docs/independent-opencode-ai-system/evidence/v1";
const fs = await import("node:fs");
const files = fs.readdirSync(dir).filter(f => f.endsWith(".json"));

let valid = 0, invalid = 0, secretHits = 0, mappingIssues = [];
const errorsById = new Map();
for (const f of files) {
  const artifact = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
  // artifact_digest must match recomputed digest (minus field)
  const { artifact_digest: _d, ...base } = artifact;
  const expectedDigest = createHash("sha256").update(JSON.stringify(base)).digest("hex");
  if (artifact.artifact_digest !== expectedDigest) errorsById.set(f, "digest mismatch");
  // validate via module validator
  const check = validateEvidenceArtifact(artifact);
  if (!check.valid) {
    invalid += 1;
    errorsById.set(f, check.errors.join("; "));
  } else valid += 1;
  // secret scan on full payload
  if (scanSecretsV1(JSON.stringify(artifact)).length) secretHits += 1;
  // 1:1 TC/EV mapping: evidence_id present
  if (!evidenceIds.has(artifact.evidence_id)) mappingIssues.push(artifact.evidence_id);
}

console.log(`Valid: ${valid}, Invalid: ${invalid}, Secret-hits: ${secretHits}`);
for (const [f, err] of errorsById) console.log(`  ${f}: ${err}`);
if (mappingIssues.length) console.log("Mapping issues:", mappingIssues);
console.log("Total files:", files.length);
