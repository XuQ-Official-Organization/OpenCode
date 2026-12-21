// OA-3 baseline security-fix batch — regression tests (one group per finding).
// SEC-001 GET authz · SEC-002 adapter-boundary RBAC · SEC-003 knowledge actorId
// SEC-004 UI XSS · AI-003 quota atomicity+propagation · AI-004 assembled-context
// egress + replay ordering · WRK-002 admission cap · WRK-003 atomic plan ·
// DATA-005 retrieval filtering.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as httpCreateServer } from "node:http";
import { openStore } from "../src/db.mjs";
import { MockAdapter, TermuxAdapter } from "../src/termux-adapter.mjs";
import { ExternalAdapter, EXTERNAL_GATES } from "../src/external-adapter.mjs";
import { seedVerifiedProviders, consumeQuota } from "../src/registry.mjs";
import { createIoaisServer, listenLoopback } from "../src/server.mjs";
import { Orchestrator } from "../src/orchestrator.mjs";
import { registerAgent } from "../src/workforce.mjs";

const T = { owner: "oa3-tok-owner", view: "oa3-tok-view", sched: "oa3-tok-sched" };
let ctx;
before(async () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-oa3-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  seedVerifiedProviders(store.db);
  const adapter = new MockAdapter(store);
  const server = createIoaisServer({ store, adapter, principals: [
    { token: T.owner, actorId: "owner-1", roles: ["owner"] },
    { token: T.view, actorId: "view-1", roles: ["viewer"] },
    { token: T.sched, actorId: "sched-1", roles: ["scheduler"] },
  ] });
  const { port } = await listenLoopback(server, 0);
  ctx = { d, store, adapter, server, base: `http://127.0.0.1:${port}` };
});
after(async () => {
  await new Promise((r) => ctx.server.close(r));
  ctx.store.close();
  rmSync(ctx.d, { recursive: true, force: true });
});

async function api(path, { method = "GET", body, token = T.owner } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers["x-ioais-token"] = token;
  const res = await fetch(ctx.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

function freshAdapter(opts = {}) {
  const d = mkdtempSync(join(tmpdir(), "ioais-oa3-u-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  seedVerifiedProviders(store.db); // registered providers + baseline quota snapshots
  return { d, store, adapter: new MockAdapter(store, opts) };
}
const criteria = [{ id: "c1", text: "ok", required: true }];
async function enqueueClaimed(adapter, title = "T", dataClass = "PUBLIC") {
  const { task } = await adapter.enqueue({ idempotencyKey: `k-${title}-${Math.random()}`, title, role: "backend-engineer", capability: "coding", acceptanceCriteria: criteria, dataClass, verificationClass: "standard" });
  const lease = await adapter.claim(task.id, "w1", 60000, `c-${title}-${Math.random()}`);
  return { task, lease };
}

// ================================ SEC-001 ================================
test("SEC-001: anonymous health is a liveness subset; data GETs require auth; audit-adjacent requires owner/admin", async () => {
  // anonymous: health open (subset), data routes 401, unknown route still 404
  const h = await api("/api/health", { token: null });
  assert.equal(h.status, 200);
  assert.equal(h.json.auditChainOk, true);
  assert.equal(h.json.integrity.ok, true);
  assert.equal(h.json.status, "ok");
  assert.ok(!("audit" in h.json), "anonymous health must not expose the full audit chain");
  assert.ok(!("ledger" in h.json), "anonymous health must not expose ledger internals");
  assert.ok(!("migrations" in h.json), "anonymous health must not expose migration internals");
  for (const p of ["/api/metrics", "/api/roles", "/api/agents", "/api/tasks", "/api/memory", "/api/knowledge?q=x", "/api/audit", "/api/providers", "/api/checkpoints"]) {
    const r = await api(p, { token: null });
    assert.equal(r.status, 401, `${p} anonymous must be 401, got ${r.status}`);
    assert.equal(r.json.error.code, "RBAC_DENIED");
  }
  assert.equal((await api("/api/nope", { token: null })).status, 404, "unknown route stays 404 (no blanket gate)");
  // viewer: authenticated data reads OK; audit-adjacent 403
  assert.equal((await api("/api/roles", { token: T.view })).status, 200);
  assert.equal((await api("/api/agents", { token: T.view })).status, 200);
  assert.equal((await api("/api/tasks", { token: T.view })).status, 200);
  for (const p of ["/api/metrics", "/api/audit", "/api/providers", "/api/checkpoints"]) {
    const r = await api(p, { token: T.view });
    assert.equal(r.status, 403, `${p} viewer must be 403, got ${r.status}`);
    assert.equal(r.json.error.code, "RBAC_DENIED");
  }
  // owner: full health + audit-adjacent reads
  const hf = await api("/api/health", { token: T.owner });
  assert.equal(hf.status, 200);
  assert.ok("audit" in hf.json && "migrations" in hf.json, "owner health keeps the full response");
  assert.equal((await api("/api/metrics", { token: T.owner })).status, 200);
  assert.equal((await api("/api/audit?limit=5", { token: T.owner })).status, 200);
  assert.equal((await api("/api/providers", { token: T.owner })).status, 200);
});

test("SEC-001b: remaining data-bearing GETs require auth (anonymous 401) — endpoint sweep", async () => {
  // Covers the GET surface not asserted in the SEC-001 test above:
  // /me, task detail, memory detail/export, benchmarks summary, gaps,
  // technologies, audit verify. Anonymous must be 401 on every one;
  // authenticated viewer reads are allowed where the route is requireAuth-only.
  for (const p of [
    "/api/me",
    "/api/tasks/nope-id",
    "/api/memory/nope-id",
    "/api/memory/nope-id/export",
    "/api/benchmarks/summary",
    "/api/gaps",
    "/api/gaps/nope-id",
    "/api/technologies",
    "/api/technologies/nope-id",
    "/api/audit/verify",
  ]) {
    const r = await api(p, { token: null });
    assert.equal(r.status, 401, `${p} anonymous must be 401, got ${r.status}`);
  }
  assert.equal((await api("/api/benchmarks/summary", { token: T.view })).status, 200);
  assert.equal((await api("/api/gaps", { token: T.view })).status, 200);
  assert.equal((await api("/api/me", { token: T.view })).status, 200);
});

// ================================ SEC-002 ================================
test("SEC-002: adapter boundary re-checks principals — viewer/anonymous denied; scheduler passes; in-process default documented", async () => {
  const { d, store, adapter } = freshAdapter();
  const { task, lease } = await enqueueClaimed(adapter, "sec002-base");
  // viewer principal → denied at the adapter boundary
  await assert.rejects(adapter.dispatch(lease, { actor: { actorId: "v", roles: ["viewer"] } }, `d-v-${Math.random()}`), (e) => e.code === "RBAC_DENIED");
  // anonymous principal → denied
  await assert.rejects(adapter.dispatch(lease, { actor: { actorId: "anonymous", roles: ["viewer"] } }, `d-a-${Math.random()}`), (e) => e.code === "RBAC_DENIED");
  // malformed principal → denied
  await assert.rejects(adapter.dispatch(lease, { actor: { roles: [] } }, `d-m-${Math.random()}`), (e) => e.code === "RBAC_DENIED");
  // scheduler principal → allowed
  const out = await adapter.dispatch(lease, { actor: { actorId: "s", roles: ["scheduler"] } }, `d-s-${Math.random()}`);
  assert.ok(out.sessionId);
  // no principal (in-process control-plane default) → allowed (documented exception)
  const { task: t2, lease: l2 } = await enqueueClaimed(adapter, "sec002-default");
  const out2 = await adapter.dispatch(l2, {}, `d-def-${Math.random()}`);
  assert.ok(out2.sessionId);
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("SEC-002: Termux (network-facing) denies by default without a principal; External rejects unconditionally", async () => {
  const { d, store } = (() => { const dd = mkdtempSync(join(tmpdir(), "ioais-oa3-t-")); const s = openStore({ primaryPath: join(dd, "primary.db") }); return { d: dd, store: s }; })();
  // fake reachable "OpenCode server" so the reachability gate passes
  const fake = httpCreateServer((req, res) => { res.writeHead(200); res.end("ok"); });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const termux = new TermuxAdapter(store, { baseUrl: `http://127.0.0.1:${fake.address().port}`, timeoutMs: 2000 });
  const { task } = await termux.enqueue({ idempotencyKey: `tk-${Math.random()}`, title: "termux", role: "backend-engineer", capability: "coding", acceptanceCriteria: criteria, dataClass: "PUBLIC" });
  const lease = await termux.claim(task.id, "w", 60000, `tc-${Math.random()}`);
  // no principal → denied by default at the network-facing boundary
  await assert.rejects(termux.dispatch(lease, {}, `td-1-${Math.random()}`), (e) => e.code === "RBAC_DENIED");
  // viewer principal → denied
  await assert.rejects(termux.dispatch(lease, { actor: { actorId: "v", roles: ["viewer"] } }, `td-2-${Math.random()}`), (e) => e.code === "RBAC_DENIED");
  // scheduler principal → passes the boundary (mock dispatch succeeds)
  const out = await termux.dispatch(lease, { actor: { actorId: "s", roles: ["scheduler"] } }, `td-3-${Math.random()}`);
  assert.ok(out.sessionId);
  // External: even fully attested + valid principal → unconditional refusal (no wire)
  const ext = new ExternalAdapter(store, { endpoint: "http://127.0.0.1:9", gates: Object.fromEntries(EXTERNAL_GATES.map((g) => [g, true])) });
  await assert.rejects(ext.dispatch({ taskId: "t", leaseId: "l", fencingEpoch: 1, workerId: "w" }, { actor: { actorId: "s", roles: ["scheduler"] } }, "te-1"), (e) => e.code === "BLOCKED_EXTERNAL_PROFILE" && /intentionally absent/.test(e.message));
  await new Promise((r) => fake.close(r));
  store.close(); rmSync(d, { recursive: true, force: true });
});

// ================================ SEC-003 ================================
test("SEC-003: knowledge mutations use the resolved principal, never body.actorId", async () => {
  const ing = await api("/api/knowledge/ingest", { method: "POST", body: { uri: "knowledge://oa3-forged", content: "oa3 forged actor test content", actorId: "victim-forged" } });
  assert.equal(ing.status, 201, JSON.stringify(ing.json));
  const audit = await api("/api/audit?limit=50", { token: T.owner });
  assert.equal(audit.status, 200);
  const reg = audit.json.rows.find((r) => r.action === "knowledge.register");
  assert.ok(reg, "knowledge.register audit event exists");
  assert.equal(reg.actor, "owner-1", "audit actor must be the token principal, not the forged body value");
  // source registration + verify also principal-derived
  const src = await api("/api/knowledge/source", { method: "POST", body: { uri: "knowledge://oa3-src", title: "oa3 src", content: "oa3 source content here", actorId: "victim-forged" } });
  assert.equal(src.status, 201);
  const ver = await api(`/api/knowledge/${encodeURIComponent(src.json.source.id)}/verify`, { method: "POST", body: { evidenceRef: "ev://oa3", toTrust: "trusted", actorId: "victim-forged" } });
  assert.equal(ver.status, 200, JSON.stringify(ver.json));
  assert.equal(ver.json.trust_grade, "trusted");
});

// ================================ SEC-004 ================================
test("SEC-004: UI renders submission-influenced fields via textContent, never innerHTML interpolation", () => {
  const html = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
  // no innerHTML template-literal assignment may remain (static markup clears only)
  assert.ok(!/innerHTML\s*=\s*`/.test(html), "innerHTML template assignment must not remain");
  assert.ok(!/innerHTML\s*=\s*[^=;\n]*\$\{/.test(html), "innerHTML must not interpolate dynamic values");
  // evidence + task fields render through safe DOM APIs
  for (const needle of ["code.textContent=e.id", "e.kind} ${e.uri", "c1.textContent=t.title", "c2.textContent=t.status", "c3.textContent=t.role", "c4.textContent=t.data_class"])
    assert.ok(html.includes(needle), `safe rendering pattern missing: ${needle}`);
  // a malicious evidence uri is stored verbatim (server does not escape) — the
  // fix is client-side rendering; verify the server round-trips it unchanged.
});

test("SEC-004 (live): malicious evidence uri round-trips as data and is served as inert text source", async () => {
  const created = await api("/api/tasks", { method: "POST", body: { title: "xss probe", role: "backend-engineer", capability: "coding", criterion: "works" } });
  const taskId = created.json.task.id;
  await api(`/api/tasks/${taskId}/claim`, { method: "POST", body: { workerId: "w" } });
  await api(`/api/tasks/${taskId}/dispatch`, { method: "POST", body: {} });
  const evil = '<img src=x onerror=alert(1)>';
  const ev = await api(`/api/tasks/${taskId}/evidence`, { method: "POST", body: { kind: "test-log", uri: evil, content: "x" } });
  assert.equal(ev.status, 201);
  const detail = await api(`/api/tasks/${taskId}`);
  assert.equal(detail.json.evidence.find((e) => e.id === ev.json.id).uri, evil, "uri stored as data (rendering safety is the UI's job)");
});

// ================================ AI-003 ================================
test("AI-003: quota consumption is atomic — two consumers on one remaining unit: exactly one succeeds", () => {
  const { d, store } = freshAdapter();
  const db = store.db, now = Date.now();
  // captured_at in the future relative to the seed snapshot → this is the latest window
  db.prepare("INSERT INTO ioais_quota_snapshots VALUES (?,?,?,?,?,?,?,?,?,?)").run("qs-race", "openrouter", ":free pool", now - 1000, now + 86400000, 49, 50, 1, "test", now + 10000);
  // consumer 1 takes the last unit; consumer 2 must see the post-consume window
  const first = consumeQuota(db, "openrouter", ":free pool", 1, now + 20000);
  assert.equal(first.remaining, 0);
  assert.throws(() => consumeQuota(db, "openrouter", ":free pool", 1, now + 21000), (e) => e.code === "QUOTA_EXHAUSTED");
  const snaps = db.prepare("SELECT COUNT(*) n FROM ioais_quota_snapshots WHERE provider_id='openrouter' AND model_id=':free pool' AND source='dispatch'").get().n;
  assert.equal(Number(snaps), 1, "loser must not write a snapshot (no double-spend)");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("AI-003: dispatch consumption failure propagates (fail-closed) and leaves an explicit audit event", async () => {
  const { d, store, adapter } = freshAdapter();
  const db = store.db, now = Date.now();
  // stale-window snapshot (reset_at in the past) with remaining=0: the router's
  // window check passes, consumption must fail — exercising the no-longer-empty catch.
  db.prepare("INSERT INTO ioais_quota_snapshots VALUES (?,?,?,?,?,?,?,?,?,?)").run("qs-fail", "openrouter", ":free pool", now - 200000, now - 100000, 50, 50, 0, "test", now + 10000);
  const { task, lease } = await enqueueClaimed(adapter, "quota-fail");
  await assert.rejects(adapter.dispatch(lease, { providerId: "openrouter", modelId: ":free pool" }, `qf-${Math.random()}`), (e) => e.code === "QUOTA_EXHAUSTED");
  const ev = db.prepare("SELECT * FROM ioais_audit_log WHERE action='quota.consume_failed' ORDER BY seq DESC").all();
  assert.ok(ev.length >= 1, "explicit consumption-failure audit event exists (detail is hash-chained; presence is the assertion)");
  store.close(); rmSync(d, { recursive: true, force: true });
});

// ================================ AI-004 ================================
test("AI-004: assembled outbound context (attached chunks) is egress-classified — secrets denied before provider call", async () => {
  const { d, store, adapter } = freshAdapter();
  const { task, lease } = await enqueueClaimed(adapter, "ctx-egress");
  await assert.rejects(
    adapter.dispatch(lease, { providerId: "openrouter", modelId: ":free pool", chunks: ["leaked credential sk-1234567890abcdefghij in retrieved chunk"] }, `ce-${Math.random()}`),
    (e) => e.code === "SECRET_REJECTED");
  const t = await adapter.getTask(task.id);
  assert.equal(t.status, "ASSIGNED", "denied before dispatch — task never left ASSIGNED");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("AI-004: replay after quota exhaustion replays the stored result (policy pre-check no longer blocks replays)", async () => {
  const { d, store, adapter } = freshAdapter();
  const db = store.db;
  const { lease } = await enqueueClaimed(adapter, "replay-order");
  const key = `rp-${Math.random()}`;
  const ctx1 = { providerId: "openrouter", modelId: ":free pool" };
  const first = await adapter.dispatch(lease, ctx1, key);
  assert.ok(first.sessionId);
  // exhaust the remaining quota AFTER the first dispatch
  const rem = db.prepare("SELECT remaining FROM ioais_quota_snapshots WHERE provider_id='openrouter' ORDER BY captured_at DESC LIMIT 1").get().remaining;
  consumeQuota(db, "openrouter", ":free pool", rem);
  // replay with the same key+payload → stored result, NOT QUOTA_EXHAUSTED
  const again = await adapter.dispatch(lease, ctx1, key);
  assert.equal(again.sessionId, first.sessionId, "idempotent replay returns the stored result");
  store.close(); rmSync(d, { recursive: true, force: true });
});

// ================================ WRK-002 ================================
test("WRK-002: claim admission enforces maxParallelTasks — the N+1-th claim is refused", async () => {
  const { d, store, adapter } = freshAdapter({ maxParallelTasks: 2 });
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const { task } = await adapter.enqueue({ idempotencyKey: `w2-${i}`, title: `w2-${i}`, role: "backend-engineer", capability: "coding", acceptanceCriteria: criteria, dataClass: "PUBLIC" });
    ids.push(task.id);
  }
  await adapter.claim(ids[0], "w1", 60000, "w2-c0");
  await adapter.claim(ids[1], "w2", 60000, "w2-c1");
  const third = await adapter.enqueue({ idempotencyKey: "w2-2", title: "w2-2", role: "backend-engineer", capability: "coding", acceptanceCriteria: criteria, dataClass: "PUBLIC" });
  await assert.rejects(adapter.claim(third.task.id, "w3", 60000, "w2-c2"), (e) => e.code === "CAPACITY_EXCEEDED");
  const inflight = Number(store.db.prepare("SELECT COUNT(*) n FROM ioais_tasks WHERE status IN ('ASSIGNED','RUNNING')").get().n);
  assert.equal(inflight, 2, "exactly maxParallelTasks in flight");
  store.close(); rmSync(d, { recursive: true, force: true });
});

// ================================ WRK-003 ================================
test("WRK-003: plan with unknown dependency fails before materialization — zero tasks persisted", async () => {
  const { d, store, adapter } = freshAdapter();
  registerAgent(store.db, { id: "ag-oa3", role: "backend-engineer" });
  const orch = new Orchestrator(adapter, store.db);
  const plan = { criteria, steps: [
    { id: "a", title: "a", dependsOn: [], capability: "coding", role: "backend-engineer" },
    { id: "b", title: "b", dependsOn: ["ghost"], capability: "coding", role: "backend-engineer" },
  ] };
  await assert.rejects(orch.enqueuePlan(plan), (e) => e.code === "PLAN_INVALID");
  const n = Number(store.db.prepare("SELECT COUNT(*) n FROM ioais_tasks").get().n);
  assert.equal(n, 0, "no dependency-less orphans survive a failed plan");
  store.close(); rmSync(d, { recursive: true, force: true });
});

test("WRK-003: mid-transaction failure rolls back every task (single-tx materialization)", async () => {
  const { d, store, adapter } = freshAdapter();
  const orch = new Orchestrator(adapter, store.db);
  const plan = { criteria, steps: [
    { id: "a", title: "valid step", dependsOn: [], capability: "coding", role: "backend-engineer" },
    { id: "b", dependsOn: ["a"], capability: "coding", role: "backend-engineer" }, // missing title → fails inside the tx
  ] };
  await assert.rejects(orch.enqueuePlan(plan), (e) => e.code === "PLAN_INVALID");
  const n = Number(store.db.prepare("SELECT COUNT(*) n FROM ioais_tasks").get().n);
  assert.equal(n, 0, "step a rolled back with step b");
  // happy path still works (wired deps, correct batches)
  const ok = { criteria, steps: [
    { id: "s1", title: "one", dependsOn: [], capability: "coding", role: "backend-engineer" },
    { id: "s2", title: "two", dependsOn: ["s1"], capability: "coding", role: "backend-engineer" },
  ] };
  const { byStep, batches } = await orch.enqueuePlan(ok);
  assert.deepEqual(batches, [[byStep.s1], [byStep.s2]]);
  const s2 = store.db.prepare("SELECT deps_json FROM ioais_tasks WHERE id=?").get(byStep.s2);
  assert.deepEqual(JSON.parse(s2.deps_json), [byStep.s1], "dependency wired in the same transaction");
  store.close(); rmSync(d, { recursive: true, force: true });
});

// ================================ DATA-005 ================================
test("DATA-005: retrieval ceiling — viewer cannot see CONFIDENTIAL memory; owner can", async () => {
  const conf = await api("/api/memory", { method: "POST", body: { title: "conf note", body: "confidential content", sensitivityClass: "CONFIDENTIAL", provenance: { source: "oa3-test" } } });
  assert.equal(conf.status, 201, JSON.stringify(conf.json));
  const inter = await api("/api/memory", { method: "POST", body: { title: "internal note", body: "internal content", sensitivityClass: "INTERNAL", provenance: { source: "oa3-test" } } });
  assert.equal(inter.status, 201);
  // viewer list: CONFIDENTIAL filtered out
  const vl = await api("/api/memory", { token: T.view });
  assert.equal(vl.status, 200);
  assert.ok(vl.json.items.some((i) => i.id === inter.json.id), "viewer sees INTERNAL");
  assert.ok(!vl.json.items.some((i) => i.id === conf.json.id), "viewer must NOT see CONFIDENTIAL");
  // viewer search: same ceiling
  const vs = await api("/api/memory?q=confidential", { token: T.view });
  assert.ok(!vs.json.items.some((i) => i.id === conf.json.id), "search respects the ceiling");
  // viewer detail: 403; owner detail: 200
  assert.equal((await api(`/api/memory/${conf.json.id}`, { token: T.view })).status, 403);
  assert.equal((await api(`/api/memory/${conf.json.id}`, { token: T.owner })).status, 200);
  // viewer export: 403 on above-ceiling item
  assert.equal((await api(`/api/memory/${conf.json.id}/export`, { token: T.view })).status, 403);
});

test("DATA-005: knowledge retrieval trust floor — viewer cannot retrieve untrusted sources; owner can", async () => {
  const src = await api("/api/knowledge/source", { method: "POST", body: { uri: "knowledge://oa3-floor", title: "floor", content: "oa3 floor corpus content", trustGrade: "untrusted" } });
  assert.equal(src.status, 201);
  const ownerQ = await api("/api/knowledge?q=floor", { token: T.owner });
  assert.ok(ownerQ.json.results.length >= 1, "owner (ceiling tier) sees untrusted sources");
  const viewQ = await api("/api/knowledge?q=floor", { token: T.view });
  assert.equal(viewQ.status, 200);
  assert.equal(viewQ.json.results.length, 0, "viewer retrieval excludes untrusted sources by default");
});
