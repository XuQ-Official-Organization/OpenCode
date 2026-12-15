#!/usr/bin/env node
// Staging rehearsal runner (WS-15): runs the complete local verification
// battery in one command — full unit/integration suite (excluding the
// rehearsal self-test to avoid recursion) plus CLI scenario checks
// (init-db -> backup -> restore, quota, serve preflight refusal).
// This is a LOCAL rehearsal: it creates no external resources and proves
// nothing about real providers (L3-local evidence packaging for G3).
// Usage: staging-rehearsal.mjs [--skip-suite] [--help]
// Exit: 0 = all checks pass, 1 = any failure.

import { spawnSync } from "node:child_process";
import { readdirSync, mkdtempSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, "..");
const cliBin = join(here, "remote-coordinator.mjs");
const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: staging-rehearsal.mjs [--skip-suite]\nRuns full local suite + CLI scenario checks. Exit 0 iff all pass. Local only — no external resources.");
  process.exit(0);
}

const checks = [];
function record(name, ok, detail = {}) {
  checks.push({ name, ok, ...detail });
  console.log(JSON.stringify({ check: name, ok, ...detail }));
}

// --- 1. Full test suite (excluding rehearsal self-test) ---
if (!args.includes("--skip-suite")) {
  const testDir = join(pkgDir, "test");
  const files = readdirSync(testDir)
    .filter((f) => f.endsWith(".test.mjs") && f !== "rehearsal.test.mjs")
    .map((f) => join(testDir, f))
    .sort();
  const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit", cwd: pkgDir });
  record("unit+integration-suite", r.status === 0, { files: files.length, exitCode: r.status ?? 1 });
} else {
  record("unit+integration-suite", true, { skipped: true });
}

// --- 2. CLI scenario checks in a temp dir ---
const dir = mkdtempSync(join(tmpdir(), "rehearsal-"));
const env = { ...process.env, REHEARSAL_KEY: randomBytes(32).toString("base64") };
const runCli = (a) => spawnSync(process.execPath, [cliBin, ...a], { encoding: "utf8", env });
try {
  const dbPath = join(dir, "ledger.db");
  let r = runCli(["init-db", dbPath]);
  record("cli:init-db", r.status === 0 && existsSync(dbPath));

  const payload = join(dir, "snap.enc.json");
  r = runCli(["backup", dbPath, payload, "--key-env", "REHEARSAL_KEY"]);
  let manifest = null;
  try { manifest = JSON.parse(r.stdout).manifest; } catch { /* recorded below */ }
  record("cli:backup", r.status === 0 && !!manifest && existsSync(payload));

  if (manifest) {
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
    const target = join(dir, "restored.db");
    r = runCli(["restore", payload, target, "--key-env", "REHEARSAL_KEY", "--manifest", join(dir, "manifest.json")]);
    record("cli:restore", r.status === 0 && existsSync(target));
  } else {
    record("cli:restore", false, { reason: "no manifest from backup step" });
  }

  r = runCli(["quota", "--used", "90", "--limit", "100"]);
  let qOk = false;
  try { qOk = JSON.parse(r.stdout).state === "CRITICAL"; } catch { /* below */ }
  record("cli:quota-critical", r.status === 0 && qOk);

  r = runCli(["serve", "--binary", "/nonexistent/opencode", "--port", "4096", "--token-env", "REHEARSAL_KEY"]);
  // REHEARSAL_KEY is base64 32B, so secret check passes; preflight must refuse (exit 2)
  record("cli:serve-preflight-refusal", r.status === 2, { exitCode: r.status });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const verdict = checks.every((c) => c.ok) ? "PASS" : "FAIL";
console.log(JSON.stringify({ rehearsal: true, verdict, checks: checks.map((c) => c.name), failed: checks.filter((c) => !c.ok).map((c) => c.name) }));
process.exit(verdict === "PASS" ? 0 : 1);
