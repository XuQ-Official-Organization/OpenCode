import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = resolve(ROOT, "src");
const BUILTINS = new Set([
  "assert", "buffer", "child_process", "crypto", "events", "fs", "http",
  "https", "module", "net", "os", "path", "perf_hooks", "process",
  "stream", "timers", "tls", "url", "util", "worker_threads", "zlib",
]);
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

// Walk the complete static ESM dependency closure of Worker-facing modules.
// This intentionally uses no parser dependency so the coordinator stays
// zero-dependency. Literal dynamic imports are included; computed imports
// fail closed because this audit cannot resolve their target.
function dependencyClosure(entries) {
  const visited = new Set();
  const pending = [...entries];
  const violations = [];
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    const absolute = resolve(SRC, file);
    assert.ok(absolute.startsWith(SRC + "/"), `dependency escapes src: ${file}`);
    assert.ok(existsSync(absolute), `missing dependency: ${file}`);
    const source = readFileSync(absolute, "utf8");
    if (/\\bimport\\s*\\(\\s*(?!["'])/.test(source)) {
      violations.push(`${file}: computed dynamic import cannot be qualified`);
    }
    const re = /(?:\\bimport\\s*(?:[^"'()]*?\\s+from\\s*)?|\\bexport\\s+[^"'()]*?\\s+from\\s*)["']([^"']+)["']/g;
    for (const match of source.matchAll(re)) {
      const specifier = match[1];
      if (specifier.startsWith("node:") || BUILTINS.has(specifier)) {
        violations.push(`${file}: Node built-in ${specifier}`);
      } else if (specifier.startsWith(".")) {
        const target = resolve(dirname(absolute), specifier);
        const relative = target.slice(SRC.length + 1);
        pending.push(relative);
      } else {
        violations.push(`${file}: external package ${specifier} requires explicit Workerd review`);
      }
    }
  }
  return { visited: [...visited].sort(), violations };
}

test("Worker-facing D1 ledger and native binding dependency closures are Workerd-safe", () => {
  const { visited, violations } = dependencyClosure([
    "adapters/d1-ledger.mjs",
    "adapters/cloudflare-d1-binding.mjs",
  ]);
  assert.deepEqual(violations, []);
  assert.ok(visited.includes("ledger-schema.mjs"));
  assert.ok(!visited.includes("ledger.mjs"), "Node SQLite ledger must not enter Worker dependency graph");
});
