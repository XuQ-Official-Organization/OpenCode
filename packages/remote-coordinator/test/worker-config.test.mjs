// Worker <-> wrangler.toml consistency guards (Cloudflare-side prep):
// the ingress Worker source and its (still unapplied) wrangler.toml must
// agree on env-var names, secrets must never be declared as [vars],
// and gated bindings (D1/R2/ratelimits/routes) must stay commented
// templates until explicit G3/G6 approval. Structural analysis only —
// nothing is deployed by this test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TARGET_ACCOUNT_ID, PROTECTED_RESOURCE_NAMES } from "../src/deploy-plan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const TOML = readFileSync(join(ROOT, "workers/ingress/wrangler.toml"), "utf8");
const SRC = readFileSync(join(ROOT, "workers/ingress/src/index.js"), "utf8");

function envNamesReadByWorker() {
  const names = new Set();
  for (const m of SRC.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  return names;
}

function declaredVars() {
  const vars = new Map();
  let inVars = false;
  for (const raw of TOML.split("\n")) {
    const line = raw.trim();
    if (/^\[vars\]\s*$/.test(line)) { inVars = true; continue; }
    if (inVars && line.startsWith("[")) break;
    if (!inVars) continue;
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*"(.*)"$/.exec(line);
    if (m) vars.set(m[1], m[2]);
  }
  return vars;
}

const SECRET_NAMES = ["ORIGIN_AUTH_TOKEN", "INGRESS_TOKEN", "OPENCODE_BASIC_PASSWORD", "OPENCODE_BASIC_USERNAME"];
const BINDING_NAMES = ["EDGE_RATE_LIMITER"];

test("worker env reads are all declared in wrangler.toml ([vars] or documented secrets)", () => {
  const read = envNamesReadByWorker();
  const vars = declaredVars();
  for (const name of read) {
    const declared = vars.has(name)
      || SECRET_NAMES.includes(name)
      || BINDING_NAMES.includes(name);
    assert.ok(declared, `worker reads env.${name} but wrangler.toml does not declare it`);
  }
  // And no stale [vars] the worker never reads.
  for (const name of vars.keys()) {
    assert.ok(read.has(name), `[vars] declares ${name} but the worker never reads it (stale config)`);
  }
});

test("secrets are documented as wrangler secrets and never declared as [vars]", () => {
  const vars = declaredVars();
  for (const name of SECRET_NAMES) {
    assert.ok(!vars.has(name), `${name} must be a wrangler secret, never a [vars] value`);
    assert.ok(TOML.includes(name), `wrangler.toml must document secret ${name}`);
  }
});

test("gated bindings stay commented templates (no live D1/R2/ratelimits/routes pre-G3)", () => {
  for (const line of TOML.split("\n")) {
    const t = line.trim();
    if (t.startsWith("#")) continue;
    for (const gated of ["[[d1_databases]]", "[[r2_buckets]]", "[[ratelimits]]", "[[routes]]"]) {
      assert.ok(!t.startsWith(gated), `${gated} must remain commented until gated deployment approval`);
    }
  }
  // The G3 templates must still be visible for the operator.
  assert.match(TOML, /# \[\[d1_databases\]\]/);
  assert.match(TOML, /database_name = "oc-ledger-staging"/);
  assert.match(TOML, /# \[\[ratelimits\]\]/);
  assert.match(TOML, /EDGE_RATE_LIMITER/);
});

test("no R2 binding in the required path and protected names never provisioned in config", () => {
  // Any active or templated R2 bucket name must not be a protected resource.
  for (const m of TOML.matchAll(/bucket_name\s*=\s*"([^"]+)"/g)) {
    assert.ok(!PROTECTED_RESOURCE_NAMES.has(m[1]), `protected resource ${m[1]} must never be used as a bucket`);
  }
  for (const m of TOML.matchAll(/database_name\s*=\s*"([^"]+)"/g)) {
    assert.ok(!PROTECTED_RESOURCE_NAMES.has(m[1]), `protected resource ${m[1]} must never be used as the ledger DB`);
  }
  assert.ok(!TOML.includes("auxqent-ai-office-preview-db") && !TOML.includes("xuq-nexus-db"),
    "protected preview DBs must not be referenced by the ingress config");
});

test("worker identity block: name/main/workers_dev/compat date + target account pin", () => {
  assert.match(TOML, /^name\s*=\s*"opencode-ingress"$/m);
  assert.match(TOML, /^main\s*=\s*"src\/index\.js"$/m);
  assert.match(TOML, /^compatibility_date\s*=\s*"\d{4}-\d{2}-\d{2}"$/m);
  assert.match(TOML, /^workers_dev\s*=\s*false$/m, "workers.dev stays off until the endpoint decision (G3)");
  assert.ok(existsSync(join(ROOT, "workers/ingress/src/index.js")), "main entry must exist");
  assert.ok(TOML.includes(TARGET_ACCOUNT_ID), "wrangler.toml must pin the verified target account id");
});

test("ORIGIN_URL is still the .invalid placeholder (real origin is a G3 write)", () => {
  const vars = declaredVars();
  assert.ok(vars.has("ORIGIN_URL"));
  assert.match(vars.get("ORIGIN_URL"), /\.invalid$/, "placeholder origin must remain until gated staging setup");
});
