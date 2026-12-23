#!/usr/bin/env node
/**
 * Component Seeder - OC-CIEP
 *
 * Seeds the component registry with components derived from REAL repository
 * artifacts (existing src modules, adapters, bin scripts, tests). No empty
 * placeholders and no fabricated capabilities: each record is built from the
 * file's actual path, header comment, and import graph.
 *
 * Usage:
 *   node bin/component-seeder.mjs             # seed into in-memory registry (report only)
 *   node bin/component-seeder.mjs --dry-run   # print what would be seeded
 *   node bin/component-seeder.mjs --db=PATH   # seed into a persistent SQLite registry
 *   node bin/component-seeder.mjs --manifest=PATH  # also write a JSON manifest
 */

import { ComponentRegistry } from "../src/component-registry.mjs";
import { validateComponentId } from "../src/component-identity.mjs";
import { validateComponent } from "../src/component-ingest.mjs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Extract a short description from the leading comment block of a file. */
function extractDescription(text, fallback) {
  const lines = text.split("\n").slice(0, 12);
  const parts = [];
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith("//")) {
      const body = t.replace(/^\/\/\s?/, "");
      if (body.length > 0) parts.push(body);
    } else if (t.startsWith("/*") || t.startsWith("*")) {
      const body = t.replace(/^\/\*\s?/, "").replace(/^\*\s?/, "").replace(/\*\/$/, "").trim();
      if (body.length > 0) parts.push(body);
    } else if (t.length > 0 && parts.length > 0) {
      break;
    }
  }
  const joined = parts.join(" ").replace(/\s+/g, " ").trim();
  return joined.length > 0 ? joined.slice(0, 300) : fallback;
}

/** Extract internal (./ or ../) module dependencies from import statements. */
function extractDependencies(text) {
  const deps = [];
  const re = /(?:from\s+["']|import\s+["'])(\.[^"']+)["']/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const spec = m[1];
    const base = spec.split("/").pop().replace(/\.mjs$/, "");
    if (base && base !== "index") deps.push(base);
  }
  return [...new Set(deps)];
}

/** Classify a repo-relative file path into {type, category, tags}. */
function classify(relPath) {
  const p = relPath.split(path.sep).join("/");
  if (p.startsWith("src/adapters/")) return { type: "tool", category: "adapter", tags: ["adapter", "integration"] };
  if (p.startsWith("src/content-sync/")) return { type: "tool", category: "content-sync", tags: ["content-sync", "storage"] };
  if (p.startsWith("bin/")) return { type: "tool", category: "cli", tags: ["cli", "entrypoint"] };
  if (p.startsWith("test/")) return { type: "tool", category: "test", tags: ["test", "verification"] };
  if (p.startsWith("src/")) return { type: "skill", category: "coordinator", tags: ["coordinator", "core"] };
  return null;
}

/** Turn a filename like "component-registry" into a path segment "component.registry". */
function nameToSegment(name) {
  return name
    .replace(/\.mjs$/, "")
    .replace(/\.test$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.+/g, ".");
}

async function collectFiles(dir, out) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      await collectFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".mjs")) {
      out.push(full);
    }
  }
}

async function buildRecord(fullPath) {
  const relPath = path.relative(PKG_ROOT, fullPath);
  const cls = classify(relPath);
  if (!cls) return null;

  const text = await readFile(fullPath, "utf8");
  const baseName = path.basename(fullPath);
  const segment = nameToSegment(baseName);
  if (!segment) return null;

  const id = `${cls.type}.${segment}`;
  if (!validateComponentId(id)) return null;

  const description = extractDescription(text, "component derived from repo file");
  const name = baseName.replace(/\.mjs$/, "").replace(/[-_]/g, " ");

  return {
    componentId: id,
    id,
    type: cls.type,
    name,
    description,
    version: "0.1.0",
    source: `repo:packages/remote-coordinator/${relPath.split(path.sep).join("/")}`,
    license: "MIT",
    category: cls.category,
    tags: cls.tags,
    dependencies: extractDependencies(text),
    compatibility: { node: ">=22" },
    securityClass: "LOW",
    lifecycleState: "REGISTERED",
    provenance: `seed:${relPath.split(path.sep).join("/")}`,
    contentType: "text/javascript",
  };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const dbPath = args.find((a) => a.startsWith("--db="))?.split("=")[1] ?? ":memory:";
  const manifestPath = args.find((a) => a.startsWith("--manifest="))?.split("=")[1];

  const files = [];
  for (const sub of ["src", "bin", "test"]) {
    await collectFiles(path.join(PKG_ROOT, sub), files);
  }

  // Build records; on duplicate ids keep the first by priority src > bin > test
  // (a module and its test file map to the same component id — the module wins).
  const priority = (p) => (p.startsWith("src") ? 0 : p.startsWith("bin") ? 1 : 2);
  const byId = new Map();
  for (const f of files) {
    const rec = await buildRecord(f);
    if (!rec) continue;
    const existing = byId.get(rec.componentId);
    if (!existing) {
      byId.set(rec.componentId, rec);
      continue;
    }
    const relNew = path.relative(PKG_ROOT, f);
    const keepNew = priority(relNew) < priority(existing.provenance.replace(/^seed:/, ""));
    if (keepNew) byId.set(rec.componentId, rec);
  }
  const records = [...byId.values()].sort((a, b) => a.componentId.localeCompare(b.componentId));

  // Fail closed: refuse to seed anything invalid.
  const invalid = records.filter((r) => !validateComponent(r).valid);
  if (invalid.length > 0) {
    console.error(`Refusing to seed: ${invalid.length} invalid record(s):`);
    for (const r of invalid) console.error(`  - ${r.id}: ${validateComponent(r).reason}`);
    process.exit(1);
  }

  const byType = { skill: 0, tool: 0, subagent: 0 };
  for (const r of records) byType[r.type] = (byType[r.type] ?? 0) + 1;

  if (dryRun) {
    console.log(`DRY RUN: ${records.length} components from real repo artifacts`);
    console.log(`  skills: ${byType.skill}, tools: ${byType.tool}, subagents: ${byType.subagent}`);
    for (const r of records) console.log(`  ${r.type.padEnd(8)} ${r.id}`);
    return;
  }

  const registry = new ComponentRegistry(dbPath);
  let created = 0;
  let skipped = 0;
  for (const r of records) {
    const res = registry.enrollComponent(r);
    if (res.created) created += 1;
    else skipped += 1;
  }
  const total = registry.listComponents({}).length;
  registry.close();

  console.log(`Seeded ${created} new, ${skipped} already-present (processed ${records.length}).`);
  console.log(`  skills: ${byType.skill}, tools: ${byType.tool}, subagents: ${byType.subagent}`);
  console.log(`  registry size (this run): ${total}`);

  if (manifestPath) {
    const manifest = {
      generatedAt: new Date().toISOString(),
      source: "repo-artifacts",
      total: records.length,
      byType,
      components: records.map((r) => ({
        id: r.componentId,
        type: r.type,
        name: r.name,
        category: r.category,
        tags: r.tags,
        dependencies: r.dependencies,
        source: r.source,
      })),
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log(`Manifest written to ${manifestPath}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
