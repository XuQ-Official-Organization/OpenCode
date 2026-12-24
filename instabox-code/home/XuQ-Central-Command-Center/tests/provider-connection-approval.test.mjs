import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("provider connection preflight refreshes approvals and enforces the exact one-use contract", async () => {
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  assert.match(app, /const latest = await api\("\/api\/approvals"\)/);
  assert.match(app, /item\.action === action/);
  assert.match(app, /item\.target_type === targetType/);
  assert.match(app, /item\.target_id === targetId/);
  assert.match(app, /item\.risk_level === expectedRisk/);
  assert.match(app, /const expectedRisk = String\(options\.riskLevel \|\| "sensitive"\)/);
  assert.match(app, /item\.environment === expectedEnvironment/);
  assert.match(app, /!item\.consumed_at/);
  assert.match(app, /item\.requester_id === actorId && item\.approver_id === actorId/);
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /actor_id: actorSubject/);
  assert.match(app, /Number\.isFinite\(Date\.parse\(item\.expires_at\)\)/);
});

test("provider connection opens only after approval and auto-prepares a correctly scoped request when missing", async () => {
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(app, /approvalHeadersFor\(\s*"provider\.connection\.create",\s*"provider_catalog"/);
  assert.match(app, /\{ createIfMissing: true, providerKey: state\.pendingProviderKey \}/);
  assert.match(app, /document\.querySelector\('\[data-view="approvals"\]'\)\?\.click\(\)/);
  assert.match(app, /No provider token has been requested, sent, or stored/);
  assert.match(api, /action === "provider\.connection\.create"/);
  assert.match(api, /targetType === "provider_catalog"/);
  assert.match(api, /providerKey === targetId/);
  assert.match(app, /risk_level: expectedRisk/);
  assert.match(app, /environment: expectedEnvironment/);
});

test("project deletion approval uses destructive risk and an exact project target", async () => {
  const app = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(app, /approvalHeadersFor\(\s*"project\.delete",\s*"project"/);
  assert.match(app, /riskLevel: "destructive"/);
  assert.match(app, /environment: "other"/);
  assert.match(app, /headers:approvalHeaders/);
  assert.match(api, /deleteProjectWithApproval\(env/);
  assert.match(api, /X-Action-Approval-Id/);
});

test("automatically prepared approval requests are owner/requester scoped, deduplicated, and time-limited", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /WHERE owner_id = \? AND requester_id = \? AND action = \? AND target_type = \? AND target_id = \?/);
  assert.match(api, /status = 'pending' AND expires_at > \?/);
  assert.equal((api.match(/ttlMs: 30 \* 60 \* 1000/g) || []).length, 2);
  assert.match(api, /\.\.\.\(providerConnectionApproval \? \{ ttlMs: 30 \* 60 \* 1000 \} : \{\}\)/);
});

test("protected provider API exposes approval-policy failure reasons without exposing credentials", async () => {
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  assert.match(api, /approvalMessages: Record<string, string>/);
  assert.match(api, /approval_already_consumed/);
  assert.match(api, /approval_expired/);
  assert.match(api, /approval_mismatch/);
  assert.match(api, /X-Action-Approval-Id/);
  assert.doesNotMatch(api, /console\.(?:log|info|debug)\([^\n]*\btoken\b/i);
});

test("deployed Worker assets stay byte-identical to the public frontend bundle", async () => {
  const [publicApp, workerApp] = await Promise.all([
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8")
  ]);
  assert.equal(publicApp, workerApp);
});
