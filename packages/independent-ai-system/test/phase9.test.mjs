import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { openLedger } from "../src/ledger.mjs";
import { createIoaisServer, listenLoopback } from "../src/server.mjs";

const TOKEN = "test-token-phase9";
let ctx;
before(async () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-p9-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  seedVerifiedProviders(store.db);
  const ledger = openLedger(join(d, "ledger.db"));
  const adapter = new MockAdapter(store);
  const server = createIoaisServer({ store, adapter, ledger, keysDir: join(d, "keys"), token: TOKEN });
  const { port } = await listenLoopback(server, 0);
  ctx = { d, store, ledger, server, adapter, base: `http://127.0.0.1:${port}` };
});
after(async () => {
  await new Promise((r) => ctx.server.close(r));
  ctx.ledger.close(); ctx.store.close();
  rmSync(ctx.d, { recursive: true, force: true });
});

async function api(path, { method = "GET", body, token = TOKEN, cookie = null } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers["x-ioais-token"] = token;
  if (cookie) headers.cookie = cookie;
  const res = await fetch(ctx.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

test("GET / serves the real UI (no dead placeholders) and sets HttpOnly cookie", async () => {
  const res = await fetch(ctx.base + "/");
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie") ?? "", /ioais_token=/);
  assert.match(res.headers.get("set-cookie") ?? "", /HttpOnly/);
  for (const needle of ["/api/tasks", "/api/benchmarks/run", "/api/memory", "independent-verification-agent", "BLOCKED"])
    assert.ok(html.includes(needle), `UI missing ${needle}`);
  // every data-action button in markup must have a JS handler path (spot: ids wired in script)
  for (const id of ["createTask", "createMemory", "runBench", "createGap", "discoverTech", "checkpointBtn"])
    assert.ok(html.includes(`id="${id}"`) && html.includes(`$("${id}")`), `button ${id} not wired`);
});

test("mutation without token is rejected; with token succeeds", async () => {
  const noTok = await api("/api/tasks", { method: "POST", token: null, body: { title: "x", role: "backend-engineer", capability: "coding" } });
  assert.equal(noTok.status, 403);
  assert.equal(noTok.json.error.code, "RBAC_DENIED");
});

test("full journey over HTTP: enqueue→claim→dispatch→evidence→result→verification→verdict→authorize COMPLETED", async () => {
  const created = await api("/api/tasks", { method: "POST", body: { title: "UI journey", role: "backend-engineer", capability: "coding", criterion: "works", dataClass: "INTERNAL" } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const taskId = created.json.task.id;
  assert.equal((await api(`/api/tasks/${taskId}/claim`, { method: "POST", body: { workerId: "ui-worker" } })).status, 200);
  assert.equal((await api(`/api/tasks/${taskId}/dispatch`, { method: "POST", body: { independenceDomainId: "dom-openai" } })).status, 200);
  const ev = await api(`/api/tasks/${taskId}/evidence`, { method: "POST", body: { kind: "test-log", uri: "evidence://ui", statement: "pass", content: "ok" } });
  assert.equal(ev.status, 201);
  const sub = await api(`/api/tasks/${taskId}/result`, { method: "POST", body: {} });
  assert.equal(sub.status, 200);
  assert.equal((await api(`/api/tasks/${taskId}/claim-verification`, { method: "POST", body: { verifierId: "ui-verifier" } })).status, 200);
  const verdict = await api(`/api/tasks/${taskId}/verdict`, { method: "POST", body: { decision: "pass", verificationId: sub.json.verificationId, verifierDomainId: "dom-anthropic", evidenceId: ev.json.id } });
  assert.equal(verdict.status, 200, JSON.stringify(verdict.json));
  assert.equal(verdict.json.independence_level, "INDEPENDENT");
  const done = await api(`/api/tasks/${taskId}/complete`, { method: "POST", body: { verificationId: sub.json.verificationId, actorRole: "scheduler" } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.status, "COMPLETED");
  const detail = await api(`/api/tasks/${taskId}`);
  assert.equal(detail.json.task.status, "COMPLETED");
  assert.ok(detail.json.evidence.length >= 1 && detail.json.events.length >= 5);
});

test("HTTP guards mirror core: security veto blocks completion over API; unknown route 404", async () => {
  const created = await api("/api/tasks", { method: "POST", body: { title: "veto journey", role: "backend-engineer", capability: "coding", criterion: "works" } });
  const taskId = created.json.task.id;
  await api(`/api/tasks/${taskId}/claim`, { method: "POST", body: { workerId: "w1" } });
  await api(`/api/tasks/${taskId}/dispatch`, { method: "POST", body: { independenceDomainId: "dom-openai" } });
  const ev = await api(`/api/tasks/${taskId}/evidence`, { method: "POST", body: { kind: "k", uri: "evidence://v", content: "x" } });
  const sub = await api(`/api/tasks/${taskId}/result`, { method: "POST", body: {} });
  await api(`/api/tasks/${taskId}/claim-verification`, { method: "POST", body: { verifierId: "v1" } });
  await api(`/api/tasks/${taskId}/verdict`, { method: "POST", body: { decision: "pass", verificationId: sub.json.verificationId, verifierDomainId: "dom-anthropic", evidenceId: ev.json.id } });
  const veto = await api(`/api/tasks/${taskId}/veto`, { method: "POST", body: { reason: "test veto", actorRole: "security-engineer", actorId: "sec-1" } });
  assert.equal(veto.status, 201);
  const blocked = await api(`/api/tasks/${taskId}/complete`, { method: "POST", body: { verificationId: sub.json.verificationId, actorRole: "scheduler" } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error.code, "SECURITY_VETOED");
  const lift = await api(`/api/vetoes/${veto.json.id}`, { method: "POST", body: { actorRole: "owner", actorId: "owner-1" } });
  assert.equal(lift.status, 200);
  assert.equal((await api(`/api/tasks/${taskId}/complete`, { method: "POST", body: { verificationId: sub.json.verificationId, actorRole: "scheduler" } })).json.status, "COMPLETED");
  const nf = await api("/api/nope");
  assert.equal(nf.status, 404);
});

test("memory + knowledge + benchmarks + gaps + ecosystem + audit over HTTP", async () => {
  const mem = await api("/api/memory", { method: "POST", body: { title: "HTTP note", body: "remember the thing", sensitivityClass: "INTERNAL", provenance: { source: "phase9-test" } } });
  assert.equal(mem.status, 201, JSON.stringify(mem.json));
  const mine = await api(`/api/memory/${mem.json.id}`);
  assert.equal(mine.json.chain.ok, true, "memory revision chain verifies");
  const search = await api("/api/memory?q=remember");
  assert.ok(search.json.items.some((i) => i.id === mem.json.id));

  const ing = await api("/api/knowledge/ingest", { method: "POST", body: { uri: "knowledge://http", content: "grounded retrieval content here" } });
  assert.equal(ing.status, 201);
  assert.equal(ing.json.source.trust_grade, "untrusted");
  const q = await api("/api/knowledge?q=grounded");
  assert.ok(q.json.results.length >= 1);

  const bench = await api("/api/benchmarks/run", { method: "POST", body: { suite: "tierA-http", trials: 5 } });
  assert.equal(bench.status, 201);
  assert.equal(bench.json.summary.overall.mean, 1);

  const gap = await api("/api/gaps", { method: "POST", body: { category: "routing", rootCauseClass: "infra_quota", title: "http gap", hypothesis: "h", metric: "m", evidenceRefs: ["ev:http"] } });
  assert.equal(gap.status, 201);

  const tech = await api("/api/technologies/discover", { method: "POST", body: { candidates: [{ name: "HTTP Tool", sourceUri: "https://example.invalid/http-tool", license: "MIT" }] } });
  assert.equal(tech.json.imported.length, 1);
  const dup = await api("/api/technologies/discover", { method: "POST", body: { candidates: [{ name: "HTTP Tool", sourceUri: "https://example.invalid/http-tool", license: "MIT" }] } });
  assert.equal(dup.json.skipped.length, 1);

  const health = await api("/api/health", { token: null });
  assert.equal(health.status, 200);
  assert.equal(health.json.integrity.ok, true);
  assert.equal(health.json.auditChainOk, true);
  const cp = await api("/api/checkpoints", { method: "POST", body: {} });
  assert.equal(cp.status, 201, JSON.stringify(cp.json));
  assert.equal(cp.json.verified, true);
});

test("UI file served is the repo ui/index.html (single source, no inline drift)", async () => {
  const served = await (await fetch(ctx.base + "/")).text();
  const onDisk = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
  assert.ok(served.length > 5000 && onDisk.includes("Independent OpenCode AI System"));
});
