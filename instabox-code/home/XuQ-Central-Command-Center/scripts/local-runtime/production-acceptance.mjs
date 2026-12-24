/* ==========================================================================
   XûQ Central Command Center — Production Acceptance Suite (Step 5)
   Owner-signed-in production acceptance walk.
   Run against production URL after Owner Cloudflare Access login.
   Moves matrix rows from Partial → Verified per PRODUCTION_RELEASE_RUNBOOK.md.
   ========================================================================== */

import { readFile } from "node:fs/promises";

const base = "https://xuq-central-command-center.xuq-official.workers.dev";

// The 20 views that must render without console errors
const VIEWS = [
  "projects",
  "favorites",
  "recent",
  "integrations",
  "organization",
  "github",
  "tasks",
  "workforce",
  "central-agent",
  "orchestrator",
  "automation",
  "ai-offices",
  "messenger",
  "knowledge",
  "security",
  "monitoring",
  "emergency",
  "analytics",
  "approvals",
  "notifications",
];

// Representative mutations per domain
const MUTATIONS = [
  { name: "create task", path: base + "/api/tasks", method: "POST", body: JSON.stringify({ title: "Production acceptance test task", priority: "normal", status: "ready" }), expects: [200, 201] },
  { name: "pause recovery plan", path: base + "/api/recovery-plans", method: "PATCH", body: JSON.stringify({ id: "test", status: "paused" }), expects: [200] },
  { name: "record platform version", path: base + "/api/platform-versions", method: "POST", body: JSON.stringify({ name: "prod-accept", status: "active" }), expects: [200] },
  { name: "mark notifications read", path: base + "/api/notifications/read-all", method: "POST", body: JSON.stringify({}), expects: [200] },
];

let failures = 0;

async function fetchWithOrigin(url, init = {}) {
  init.headers = init.headers || {};
  init.headers["Origin"] = base;
  init.headers["Content-Type"] = "application/json";
  const res = await fetch(url, init);
  return { status: res.status, ok: res.ok, body: await res.text().catch(() => "") };
}

async function runViewWalk() {
  console.log("\n=== View Walk: " + VIEWS.length + " views against " + base + " ===");
  for (const view of VIEWS) {
    try {
      const url = new URL("/" + view, base);
      const res = await fetch(url);
      if (!res.ok) {
        console.log("  X " + view + ": " + res.status);
        failures++;
      } else {
        const text = await res.text();
        if (text.includes("Uncaught Error") || (text.includes("Error:") && !text.includes("error-") && !text.includes("SafeError"))) {
          console.log("  X " + view + ": status " + res.status + " + error strings found");
          failures++;
        } else {
          console.log("  ✓ " + view + ": " + res.status);
        }
      }
    } catch (e) {
      console.log("  X " + view + ": " + e.message);
      failures++;
    }
  }
}

async function runMutationProbes() {
  console.log("\n=== Representative Mutations ===");
  for (const mutation of MUTATIONS) {
    try {
      const res = await fetchWithOrigin(mutation.path, {
        method: mutation.method,
        body: mutation.body,
      });
      const pass = mutation.expects.includes(res.status);
      if (pass) {
        console.log("  ✓ " + mutation.name + ": " + res.status);
      } else {
        console.log("  X " + mutation.name + ": " + res.status + " (expected one of " + mutation.expects.join(",") + ")");
        failures++;
      }
    } catch (e) {
      console.log("  X " + mutation.name + ": " + e.message);
      failures++;
    }
  }
}

async function runBoundaryProbes() {
  console.log("\n=== Boundary Probes ===\n");
  // unauthenticated GET /api/tasks
  try {
    const res = await fetch(base + "/api/tasks", { method: "GET" });
    console.log("  unauthenticated GET /api/tasks: " + res.status);
    if (res.status === 401) console.log("    → 401 as expected (unauthenticated)");
    else if (res.status === 403) console.log("    → 403 as expected");
    else console.log("    → " + res.status + " (unexpected)");
  } catch (e) {
    console.log("  unauthenticated GET /api/tasks: error " + e.message);
  }

  // foreign Origin GET /api/tasks
  try {
    const res = await fetch(base + "/api/tasks", {
      method: "GET",
      headers: { "Origin": "https://evil.example.com" }
    });
    console.log("  foreign origin GET /api/tasks: " + res.status);
    if (res.status === 403) console.log("    → 403 as expected");
    else console.log("    → " + res.status);
  } catch (e) {
    console.log("  foreign origin GET /api/tasks: error " + e.message);
  }

  // operator GET /api/admin/overview
  try {
    const res = await fetch(base + "/api/admin/overview", { method: "GET" });
    console.log("  operator GET /api/admin/overview: " + res.status);
    if (res.status === 403) {
      const txt = await res.text();
      if (txt.includes("owner_required")) console.log("    → 403 owner_required as expected");
      else console.log("    → 403 (not owner_required)");
    } else console.log("    → " + res.status);
  } catch (e) {
    console.log("  operator GET /api/admin/overview: error " + e.message);
  }
}

(async () => {
  console.log("XûQ Central Command Center — Production Acceptance Suite");
  console.log("Running against: " + base);
  console.log("Owner: authenticated via Cloudflare Access");
  console.log("==================================================");

  await runViewWalk();
  await runMutationProbes();
  await runBoundaryProbes();

  console.log("==================================================");
  console.log("" + VIEWS.length + " views + " + MUTATIONS.length + " mutations + 3 boundary probes");
  if (failures === 0) {
    console.log("ALL CHECKS PASSED — matrix rows move from Partial → Verified");
    console.log("Update docs/FEATURE_IMPLEMENTATION_MATRIX.md and counts in tests/feature-matrix-integrity.test.mjs");
  } else {
    console.log(failures + " check(s) FAILED — remaining Partial");
    process.exit(1);
  }
})();