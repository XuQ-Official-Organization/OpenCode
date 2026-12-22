import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = resolve(ROOT, "src");
const BUILTINS = new Set([
  "_http_agent", "_http_client", "_http_common", "_http_incoming", "_http_outgoing",
  "_http_server", "_stream_duplex", "_stream_passthrough", "_stream_readable",
  "_stream_transform", "_stream_wrap", "_stream_writable", "_tls_common", "_tls_wrap",
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
  "constants", "crypto", "dgram", "diagnostics_channel", "dns", "domain",
  "events", "fs", "http", "http2", "https", "inspector", "module", "net",
  "os", "path", "perf_hooks", "process", "punycode", "querystring", "readline",
  "repl", "sqlite", "stream", "string_decoder", "sys", "test", "timers", "tls",
  "trace_events", "tty", "url", "util", "v8", "vm", "wasi", "worker_threads", "zlib",
]);

function parseModuleSpecifiers(source, file) {
  const specifiers = [];
  const violations = [];
  const staticImports = /(?:\bimport\s*(?:[^"'()]*?\s+from\s*)?|\bexport\s+[^"'()]*?\s+from\s*)["']([^"']+)["']/g;
  for (const match of source.matchAll(staticImports)) specifiers.push(match[1]);

  // Parse every import(...) argument. Only plain string literals are accepted;
  // comments, templates, concatenation, and computed expressions fail closed.
  const dynamicImports = /\bimport\s*\(([^)]*)\)/g;
  for (const match of source.matchAll(dynamicImports)) {
    const literal = /^(['"])([^'"\\]+)\1$/.exec(match[1].trim());
    if (literal) specifiers.push(literal[2]);
    else violations.push(`${file}: non-literal dynamic import cannot be qualified`);
  }
  return { specifiers, violations };
}

function isNodeBuiltin(specifier) {
  return specifier.startsWith("node:") || BUILTINS.has(specifier.split("/")[0]);
}

// Walk the complete static and literal-dynamic ESM dependency closure of
// Worker-facing modules. No parser dependency is added to the zero-dependency
// coordinator. Unsupported dynamic-import syntax fails closed.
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
    const parsed = parseModuleSpecifiers(source, file);
    violations.push(...parsed.violations);
    for (const specifier of parsed.specifiers) {
      if (isNodeBuiltin(specifier)) {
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

test("import-graph parser includes literal dynamic imports and rejects computed imports", () => {
  const parsed = parseModuleSpecifiers(
    'import("./lazy.mjs"); import("node:fs");',
    "fixture.mjs",
  );
  assert.deepEqual(parsed.specifiers, ["./lazy.mjs", "node:fs"]);
  assert.deepEqual(parsed.violations, []);
  const computed = parseModuleSpecifiers("import(resolveTarget())", "fixture.mjs");
  assert.deepEqual(computed.specifiers, []);
  assert.match(computed.violations[0], /non-literal dynamic import/);
});

test("bare Node builtin subpaths are recognized", () => {
  assert.equal(isNodeBuiltin("assert/strict"), true);
  assert.equal(isNodeBuiltin("timers/promises"), true);
  assert.equal(isNodeBuiltin("node:sqlite"), true);
  assert.equal(isNodeBuiltin("@scope/package"), false);
});

test("Worker-facing D1 ledger and native binding dependency closures are Workerd-safe", () => {
  const { visited, violations } = dependencyClosure([
    "adapters/d1-ledger.mjs",
    "adapters/cloudflare-d1-binding.mjs",
  ]);
  assert.deepEqual(violations, []);
  assert.ok(visited.includes("ledger-schema.mjs"));
  assert.ok(!visited.includes("ledger.mjs"), "Node SQLite ledger must not enter Worker dependency graph");
});
