import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RUNNER = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "staging-rehearsal.mjs");

test("rehearsal runner: --help exits 0; --skip-suite scenario checks all pass", () => {
  const help = spawnSync(process.execPath, [RUNNER, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--skip-suite/);

  const r = spawnSync(process.execPath, [RUNNER, "--skip-suite"], { encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const verdict = lines.find((l) => l.rehearsal === true);
  assert.equal(verdict.verdict, "PASS");
  for (const name of ["cli:init-db", "cli:backup", "cli:restore", "cli:quota-critical", "cli:serve-preflight-refusal"]) {
    assert.ok(lines.some((l) => l.check === name && l.ok === true), `check ${name} passed`);
  }
  // secret value must never appear in runner output
  assert.doesNotMatch(r.stdout, /REHEARSAL_KEY\s*=\s*\S{20,}/);
});
