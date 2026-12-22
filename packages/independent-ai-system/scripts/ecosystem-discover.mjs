// Module 23 — Ecosystem Intelligence: discovery fetcher (read-only GitHub search API).
// Queries public GitHub search for candidate repositories, runs 15-point evaluation,
// and ingests into the technology registry (no execution, no paid services).
// Usage: node scripts/ecosystem-discover.mjs <query> [outJsonPath]
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { openStore } from "../src/db.mjs";
import { registerTechnology, transitionTechnology } from "../src/ecosystem.mjs";

const DEFAULT_QUERY = "language:javascript stars:>100 license:mit pushed:>2025-01-01";

function evaluateCandidate(repo) {
  return {
    sourceUrl: repo.html_url,
    license: repo.license?.spdx_id ?? "unknown",
    version: repo.default_branch ?? null,
    maintenance: repo.pushed_at,
    security: repo.archived ? "archived" : "unreviewed",
    privacy: "public",
    compatibility: repo.language === "JavaScript" || repo.language === "TypeScript" ? "compatible" : "review",
    freeTier: "open-source",
    hiddenCosts: "review resource usage",
    portability: repo.archived ? "locked" : "portable",
    lockIn: repo.archived ? "high" : "low",
    rollback: repo.archived ? "fork required" : "switch away",
  };
}

export async function discoverEcosystem(query = DEFAULT_QUERY, fetchFn = fetch) {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=10`;
  const res = await fetchFn(url, {
    headers: { accept: "application/vnd.github+json", "user-agent": "ioais-ecosystem-discovery" },
  });
  if (!res.ok) throw new Error(`GitHub API error ${res.status}`);
  const j = await res.json();
  return {
    query,
    total: j.total_count,
    candidates: (j.items ?? []).map((r) => ({
      name: r.full_name,
      sourceUrl: r.html_url,
      description: r.description,
      stars: r.stargazers_count,
      ...evaluateCandidate(r),
    })),
  };
}

export function ingestDiscoveries(db, discoveries, now = Date.now()) {
  const results = [];
  for (const c of discoveries.candidates ?? []) {
    const t = registerTechnology(db, {
      name: c.name,
      sourceUri: c.sourceUrl,
      license: c.license,
      category: "library",
      securityStatus: c.security,
      freeTierVerified: true,
      version: c.version,
      evidenceRef: `github-search-${discoveries.query}`,
      rollbackPlan: c.rollback,
    }, now);
    results.push({ id: t.id, name: t.name, status: t.status });
  }
  return { ingested: results.length, candidates: results };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const query = process.argv[2] ?? DEFAULT_QUERY;
  const report = await discoverEcosystem(query);
  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (process.argv[3]) writeFileSync(process.argv[3], json + "\n");
}
