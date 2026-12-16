import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/db.mjs";
import { MockAdapter } from "../src/termux-adapter.mjs";
import { seedVerifiedProviders } from "../src/registry.mjs";
import { openLedger } from "../src/ledger.mjs";
import { createIoaisServer, listenLoopback } from "../src/server.mjs";

// S3: HTTP authority must come from the server-side principal registry
// (token -> {actorId, roles}); body actorId/actorRole are hints at most.
const T = {
  owner: "tok-owner", sched: "tok-sched", sec: "tok-sec", ver: "tok-ver", view: "tok-view",
};
let ctx;
before(async () => {
  const d = mkdtempSync(join(tmpdir(), "ioais-s3-"));
  const store = openStore({ primaryPath: join(d, "primary.db") });
  seedVerifiedProviders(store.db);
  const ledger = openLedger(join(d, "ledger.db"));
  const adapter = new MockAdapter(store);
  const principals = [
    { token: T.owner, actorId: "owner-1", roles: ["owner"] },
    { token: T.sched, actorId: "sched-1", roles: ["scheduler"] },
    { token: T.sec, actorId: "sec-1", roles: ["security-engineer"] },
    { token: T.ver, actorId: "ver-1", roles: ["independent-verification-agent"] },
    { token: T.view, actorId: "view-1", roles: ["viewer"] },
  ];
  const server = createIoaisServer({ store, adapter, ledger, keysDir: join(d, "keys"), principals });
  const { port } = await listenLoopback(server, 0);
  ctx = { d, store, ledger, server, adapter, base: `http://127.0.0.1:${port}` };
});
after(async () => {
  await new Promise((r) => ctx.server.close(r));
  ctx.ledger.close(); ctx.store.close();
  rmSync(ctx.d, { recursive: true, force: true });
});

async function api(path, { method = "GET", body, token = T.owner, cookie = null } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers["x-ioais-token"] = token;
  if (cookie) headers.cookie = cookie;
  const res = await fetch(ctx.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

async function journeyToVerdict() {
  const created = await api("/api/tasks", { method: "POST", token: T.sched, body: { title: "s3 journey", role: "backend-engineer", capability: "coding", criterion: "works", dataClass: "INTERNAL" } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const taskId = created.json.task.id;
  assert.equal((await api(`/api/tasks/${taskId}/claim`, { method: "POST", token: T.sched, body: { workerId: "w-s3" } })).status, 200);
  assert.equal((await api(`/api/tasks/${taskId}/dispatch`, { method: "POST", token: T.sched, body: { independenceDomainId: "dom-openai" } })).status, 200);
  const ev = await api(`/api/tasks/${taskId}/evidence`, { method: "POST", token: T.sched, body: { kind: "k", uri: "evidence://s3", content: "x" } });
  assert.equal(ev.status, 201);
  const sub = await api(`/api/tasks/${taskId}/result`, { method: "POST", token: T.sched, body: {} });
  assert.equal(sub.status, 200, JSON.stringify(sub.json));
  return { taskId, evId: ev.json.id, verificationId: sub.json.verificationId };
}

test("GET /api/me returns the token principal; unauthenticated is 401", async () => {
  const me = await api("/api/me", { token: T.view });
  assert.equal(me.status, 200);
  assert.deepEqual(me.json, { actorId: "view-1", roles: ["viewer"], auth: "token-principal" });
  assert.equal((await api("/api/me", { token: null })).status, 401);
});

test("forged body actorRole cannot escalate: viewer token + actorRole=owner still denied at core", async () => {
  const { taskId } = await journeyToVerdict();
  const forged = await api(`/api/tasks/${taskId}/veto`, { method: "POST", token: T.view, body: { reason: "x", actorRole: "security-engineer", actorId: "sec-1" } });
  assert.equal(forged.status, 403);
  assert.equal(forged.json.error.code, "RBAC_DENIED");
});

test("role separation over HTTP: scheduler cannot veto, security can; security cannot lift, owner can", async () => {
  const { taskId } = await journeyToVerdict();
  const bySched = await api(`/api/tasks/${taskId}/veto`, { method: "POST", token: T.sched, body: { reason: "x", actorRole: "security-engineer" } });
  assert.equal(bySched.status, 403);
  assert.equal(bySched.json.error.code, "RBAC_DENIED");
  const bySec = await api(`/api/tasks/${taskId}/veto`, { method: "POST", token: T.sec, body: { reason: "real veto" } });
  assert.equal(bySec.status, 201, JSON.stringify(bySec.json));
  const liftBySec = await api(`/api/vetoes/${bySec.json.id}`, { method: "POST", token: T.sec, body: { actorRole: "owner" } });
  assert.equal(liftBySec.status, 403);
  const liftByOwner = await api(`/api/vetoes/${bySec.json.id}`, { method: "POST", token: T.owner, body: {} });
  assert.equal(liftByOwner.status, 200);
});

test("verifier role gate: scheduler token cannot claim verification or submit verdict", async () => {
  const { taskId, verificationId, evId } = await journeyToVerdict();
  const badClaim = await api(`/api/tasks/${taskId}/claim-verification`, { method: "POST", token: T.sched, body: { verifierId: "sched-1" } });
  assert.equal(badClaim.status, 403);
  assert.equal(badClaim.json.error.code, "RBAC_DENIED");
  assert.equal((await api(`/api/tasks/${taskId}/claim-verification`, { method: "POST", token: T.ver, body: {} })).status, 200);
  const badVerdict = await api(`/api/tasks/${taskId}/verdict`, { method: "POST", token: T.sched, body: { decision: "pass", verificationId, verifierDomainId: "dom-anthropic", evidenceId: evId } });
  assert.equal(badVerdict.status, 403);
});

test("forged completion: security token + actorRole=scheduler cannot complete; scheduler can (full principal-separated journey)", async () => {
  const { taskId, verificationId, evId } = await journeyToVerdict();
  assert.equal((await api(`/api/tasks/${taskId}/claim-verification`, { method: "POST", token: T.ver, body: {} })).status, 200);
  const verdict = await api(`/api/tasks/${taskId}/verdict`, { method: "POST", token: T.ver, body: { decision: "pass", verificationId, verifierDomainId: "dom-anthropic", evidenceId: evId } });
  assert.equal(verdict.status, 200, JSON.stringify(verdict.json));
  const forged = await api(`/api/tasks/${taskId}/complete`, { method: "POST", token: T.sec, body: { verificationId, actorRole: "scheduler", actorId: "sched-1" } });
  assert.equal(forged.status, 403);
  assert.equal(forged.json.error.code, "APPROVAL_REQUIRED");
  const done = await api(`/api/tasks/${taskId}/complete`, { method: "POST", token: T.sched, body: { verificationId } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.status, "COMPLETED");
});

test("approval identity is principal-derived: forged requester ignored; self-approval blocked for same principal", async () => {
  const { taskId } = await journeyToVerdict();
  const req = await api(`/api/tasks/${taskId}/approvals`, { method: "POST", token: T.owner, body: { action: "completion", requester: "victim-forged" } });
  assert.equal(req.status, 201, JSON.stringify(req.json));
  const stored = await ctx.adapter.getApproval(req.json.id);
  assert.equal(stored.requester, "owner-1");
  const selfDecide = await api(`/api/approvals/${req.json.id}`, { method: "POST", token: T.owner, body: { decision: "approve" } });
  assert.equal(selfDecide.status, 403);
  assert.equal(selfDecide.json.error.code, "SELF_APPROVAL_BLOCKED");
});

test("viewer principal cannot decide approvals or toggle degraded mode", async () => {
  const { taskId } = await journeyToVerdict();
  const req = await api(`/api/tasks/${taskId}/approvals`, { method: "POST", token: T.sched, body: { action: "completion" } });
  assert.equal(req.status, 201);
  const decide = await api(`/api/approvals/${req.json.id}`, { method: "POST", token: T.view, body: { decision: "approve", actorRole: "owner" } });
  assert.equal(decide.status, 403);
  const deg = await api("/api/admin/degraded", { method: "POST", token: T.view, body: { degraded: true, actorRole: "owner" } });
  assert.equal(deg.status, 403);
});

test("tampered cookie rejected; genuine owner cookie from GET / authenticates as owner principal", async () => {
  const home = await fetch(ctx.base + "/");
  const cookie = home.headers.get("set-cookie").split(";")[0];
  const ok = await api("/api/me", { token: null, cookie });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.actorId, "owner-1");
  const bad = await api("/api/tasks", { method: "POST", token: null, cookie: "ioais_token=tampered-value", body: { title: "x", role: "backend-engineer", capability: "coding" } });
  assert.equal(bad.status, 403);
  assert.equal(bad.json.error.code, "RBAC_DENIED");
});
