import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

test("D1Ledger Workerd dependency edge uses runtime-neutral ledger schema", () => {
  const d1 = read("src/adapters/d1-ledger.mjs");
  const schema = read("src/ledger-schema.mjs");
  const nodeLedger = read("src/ledger.mjs");
  assert.match(d1, /from ["']\.\.\/ledger-schema\.mjs["']/);
  assert.doesNotMatch(d1, /from ["']\.\.\/ledger\.mjs["']/);
  assert.doesNotMatch(schema, /node:sqlite|node:|from ["'](?:fs|path|sqlite|crypto|worker_threads)["']/);
  assert.match(nodeLedger, /from ["']node:sqlite["']/);
  assert.match(nodeLedger, /from ["']\.\/ledger-schema\.mjs["']/);
});
