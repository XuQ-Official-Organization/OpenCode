// Phase 11 release evidence pack — signed, reproducible, honest.
// Aggregates executed evidence only: integrity, audit/ledger chains, Tier-A
// summary (existing runs), checkpoint signature, migration checksums, and a
// caller-supplied test summary (from an actual `node --test` run). It never
// invents results and never claims production deployment (Phase 12 gate).
import { randomUUID, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { canonical, sha256, integrityReport, listMigrations } from "./db.mjs";
import { verifyChain, headHash } from "./audit.mjs";
import { verifyLedger } from "./ledger.mjs";
import { checkpointPayload } from "./checkpoints.mjs";
import { summarizeRuns, FIXTURE_SET_HASH } from "./benchmarks.mjs";

export const BLOCKED_ITEMS = [
  { item: "Phase 10 external profile (Session 1)", status: "BLOCKED", reason: "Session 1 G2/G3 + U4 + separate owner approval" },
  { item: "Tier-B benchmarks vs Astra 6.3 / Fable 5.2", status: "BLOCKED", reason: "U5: no authorized budget; $0 policy" },
  { item: "Phase 12 production deployment", status: "BLOCKED", reason: "separate production approval required; nothing deployed by this pack" },
  { item: "External MCP servers", status: "BLOCKED", reason: "disabled pending separate approval" },
];

export function buildEvidencePack({ store, ledger = null, keys = null, testSummary = null, tierASuite = "tierA-core", now = Date.now() } = {}) {
  if (!store?.db) throw new Error("store required");
  const db = store.db;
  const audit = verifyChain(db);
  const led = ledger ? verifyLedger(ledger) : null;
  const payload = checkpointPayload(db);
  const counts = {};
  for (const t of ["ioais_tasks", "ioais_evidence", "ioais_verifications", "ioais_memory_items", "ioais_benchmark_runs", "ioais_gap_registry", "ioais_technology_registry", "ioais_audit_log"])
    counts[t] = Number(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n);
  let tierA = null;
  try { const s = summarizeRuns(db, tierASuite); if (s.runCount) tierA = { suite: tierASuite, runCount: s.runCount, overall: s.overall, generalization: s.generalization, persistentFailures: s.persistentFailures, fixtureSetHash: FIXTURE_SET_HASH }; } catch {}
  const body = {
    kind: "IOAIS_EVIDENCE_PACK", version: 1, generatedAt: new Date(now).toISOString(),
    integrity: integrityReport(db), auditChain: audit, auditHead: headHash(db),
    ledger: led, migrations: listMigrations().map((m) => ({ version: m.version, file: m.file, checksum: m.checksum })),
    checkpointPayload: payload, counts,
    testSummary: testSummary ?? { provided: false, note: "no test summary supplied; run `npm test` and pass --tests-json" },
    tierA, blocked: BLOCKED_ITEMS,
    honesty: "This pack evidences local Tier-A/deterministic behavior only. It does not evidence model superiority, Tier-B results, production deployment, or external-profile readiness.",
  };
  const packHash = sha256(canonical(body));
  let signature = null, keyId = keys?.keyId ?? null;
  if (keys?.privateKey) signature = cryptoSign(null, Buffer.from(canonical({ body, packHash })), keys.privateKey).toString("base64");
  return { ...body, packHash, signingKeyId: keyId, signature, publicKey: keys?.publicKey ?? null };
}

export function verifyEvidencePack(pack, publicKeyPem) {
  if (!pack?.signature || !publicKeyPem) return false;
  const { packHash, signingKeyId, signature, publicKey, ...body } = pack;
  if (sha256(canonical(body)) !== packHash) return false;
  try { return cryptoVerify(null, Buffer.from(canonical({ body, packHash })), publicKeyPem, Buffer.from(signature, "base64")); }
  catch { return false; }
}

export function renderEvidencePackMarkdown(pack) {
  const f = (n) => (n === null || n === undefined ? "n/a" : Number(n).toFixed(4));
  const lines = [
    "# Release Evidence Pack (Phase 11)", "",
    `Generated: ${pack.generatedAt} · packHash: \`${pack.packHash}\` · signingKeyId: ${pack.signingKeyId ?? "none"} · signed: ${pack.signature ? "yes" : "no"}`,
    `Integrity ok: ${pack.integrity.ok} · audit chain ok: ${pack.auditChain.ok} (${pack.auditChain.count ?? 0} entries) · ledger: ${pack.ledger ? `ok=${pack.ledger.ok}` : "not configured"}`,
    `Tests: ${pack.testSummary.provided === false ? "NOT SUPPLIED" : `${pack.testSummary.pass}/${pack.testSummary.tests} pass, ${pack.testSummary.fail} fail`}`,
    pack.tierA ? `Tier-A: suite=${pack.tierA.suite} runs=${pack.tierA.runCount} mean=${f(pack.tierA.overall.mean)} generalization=${f(pack.tierA.generalization?.mean)} failures=${pack.tierA.persistentFailures.join(",") || "none"}` : "Tier-A: no runs recorded",
    "", "## Counts", ...Object.entries(pack.counts).map(([k, v]) => `- ${k}: ${v}`),
    "", "## Migrations", ...pack.migrations.map((m) => `- v${m.version} ${m.file} sha256:${m.checksum.slice(0, 16)}…`),
    "", "## Blocked (not claimed)", ...pack.blocked.map((b) => `- ${b.item}: ${b.status} — ${b.reason}`),
    "", `> ${pack.honesty}`, "",
  ];
  return lines.join("\n");
}

export function writeEvidencePack(pack, outMd, outJson) {
  writeFileSync(outMd, renderEvidencePackMarkdown(pack));
  writeFileSync(outJson, JSON.stringify(pack, null, 2) + "\n");
  return { outMd, outJson, hash: sha256(readFileSync(outJson, "utf8")) };
}
