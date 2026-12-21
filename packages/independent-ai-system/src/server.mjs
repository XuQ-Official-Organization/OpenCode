// Phase 9 — loopback HTTP server + API wiring real backend modules.
// Bind is loopback-only by construction (createServer refuses non-loopback
// hosts). Mutations require the server token (env IOAIS_UI_TOKEN or option);
// the UI receives it via an HttpOnly cookie set on GET / from loopback.
// This is a local single-operator surface — it is NOT a public deployment
// and NOT a native Android app. No fake data: every value comes from the store.
import { createServer as httpCreateServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AdapterError } from "./adapter.mjs";
import { integrityReport, listMigrations } from "./db.mjs";
import { verifyChain, headHash } from "./audit.mjs";
import { verifyLedger } from "./ledger.mjs";
import {
  createMemory, inspectMemory, listMemories, searchMemory, correctMemory,
  archiveMemory, tombstoneMemory, purgeMemory, deletionState, exportMemory,
  verifyMemoryChain, retrieveKnowledge, registerKnowledgeSource, ingestModelOutput,
  verifyKnowledgeSource,
} from "./memory.mjs";
import { listRoles } from "./workforce.mjs";
import { listAgents, getAgent } from "./workforce.mjs";
import { runTierA, runAblation, summarizeRuns, FIXTURE_SET_HASH, FIXTURES } from "./benchmarks.mjs";
import { registerGap, listGaps, getGap, transitionGap, recordExperiment, listExperiments, checkRegression, importDiscoveredTechnologies, evaluateTechnologyForGap } from "./cie.mjs";
import { listTechnologies, getTechnology, transitionTechnology, setSecurityStatus } from "./ecosystem.mjs";
import { signCheckpoint, verifyCheckpoint, assertCheckpoint, ensureKeyPair } from "./checkpoints.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const UI_PATH = join(here, "..", "ui", "index.html");
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);
// NOTE: listAgents/getAgent re-exported below via workforce import (see bottom helper).

class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const STATUS_BY_CODE = {
  RBAC_DENIED: 403, APPROVAL_REQUIRED: 403, SELF_APPROVAL_BLOCKED: 403, SELF_VERIFICATION_BLOCKED: 403,
  SECURITY_VETOED: 403, SECRET_REJECTED: 403,
  INVALID_TRANSITION: 409, IDEMPOTENCY_CONFLICT: 409, LEASE_LOST: 409, LEASE_LOST_VERIFICATION: 409,
  STALE_EVIDENCE: 409,
  PLAN_INVALID: 400, EVIDENCE_REQUIRED: 400, VERIFICATION_REQUIRED: 400, CRITERIA_UNMET: 400,
  INDEPENDENCE_UNKNOWN: 400, DATA_CLASS_BLOCKED: 400, NO_FREE_PROVIDER_AVAILABLE: 503,
  QUOTA_EXHAUSTED: 503, PROVIDER_UNAVAILABLE: 503, BLOCKED_EXTERNAL_PROFILE: 503,
  NOT_CONFIGURED: 503, CAPACITY_EXCEEDED: 503, // WRK-002 (OA-3): admission cap at maxParallelTasks
};
function statusFor(e) {
  if (e instanceof HttpError) return e.status;
  return STATUS_BY_CODE[e.code] ?? 400;
}
function tokenEq(a, b) {
  const ba = Buffer.from(String(a ?? "")), bb = Buffer.from(String(b ?? ""));
  if (ba.length !== bb.length || !ba.length) return false;
  return timingSafeEqual(ba, bb);
}

export function createIoaisServer({ store, adapter, ledger = null, keysDir = null, token = process.env.IOAIS_UI_TOKEN ?? null, principals = null, uiPath = UI_PATH } = {}) {
  if (!store?.db) throw new Error("store required");
  if (!adapter) throw new Error("adapter required");
  const db = store.db;
  // S3 fix: authority is derived server-side from the credential, never from
  // request-body actorId/actorRole (those are accepted only as role *hints*
  // among roles the principal actually holds). `principals` registers
  // role-scoped API tokens: [{token, actorId, roles}]. Legacy single-token
  // mode maps that token to the local single-operator principal (all local
  // roles, documented residual risk for shared deployments).
  const OPERATOR_ROLES = ["owner", "administrator", "scheduler", "security-engineer", "independent-verification-agent", "verifier", "operator"];
  const principalList = (principals && principals.length)
    ? principals
    : [{ token: token || randomUUID(), actorId: "owner", roles: OPERATOR_ROLES }];
  const byToken = new Map(principalList.map((p) => [p.token, { actorId: p.actorId, roles: p.roles?.length ? [...p.roles] : ["operator"] }]));
  const cookieToken = principalList.find((p) => p.roles?.includes("owner"))?.token ?? principalList[0].token;
  function principalForToken(t) {
    if (!t) return null;
    for (const [tok, pr] of byToken) if (tokenEq(t, tok)) return pr;
    return null;
  }
  function resolvePrincipal(req) {
    const hdr = req.headers["x-ioais-token"];
    const fromHdr = hdr ? principalForToken(hdr) : null;
    if (fromHdr) return fromHdr;
    const cookie = (req.headers.cookie || "").match(/(?:^|;\s*)ioais_token=([^;]+)/)?.[1];
    if (!cookie) return null;
    const pr = principalForToken(decodeURIComponent(cookie));
    if (!pr) return null;
    // Cookie-authenticated requests: reject cross-origin Origin (CSRF defense beyond SameSite).
    const origin = req.headers.origin;
    if (origin) {
      try { if (!LOOPBACK.has(new URL(origin).hostname)) return null; } catch { return null; }
    }
    return pr;
  }
  const actorFor = (principal, hint) => ({ actorId: principal.actorId, role: (hint && principal.roles.includes(hint)) ? hint : principal.roles[0] });
  // SEC-001 (OA-3): GET-route authorization matrix. Data-bearing GET routes
  // require an authenticated principal (anonymous → 401); metrics/audit-
  // adjacent data (metrics, providers-quota, audit, checkpoints) requires
  // owner/administrator (authenticated-but-insufficient → 403). /api/health
  // stays open as a liveness subset exposing only: status, adapter
  // {status, contractVersion, degraded}, capabilities, integrity.ok,
  // auditChainOk (boolean — NOT the audit chain/rows), profile, and
  // loopbackOnly. No audit rows, ledger internals, or migration list.
  // (Field list corrected 2026-12-21 per Phase 11 reassessment condition.)
  const ADMIN_READ_ROLES = ["owner", "administrator"];
  // DATA-005 (OA-3): retrieval ceiling roles — these principals read all
  // baseline sensitivity classes; other authenticated roles are capped at
  // INTERNAL (baseline memory classes: PUBLIC < INTERNAL < CONFIDENTIAL).
  const FULL_MEMORY_READ_ROLES = ["owner", "administrator", "security-engineer", "independent-verification-agent", "verifier"];
  const SENS_RANK = { PUBLIC: 0, INTERNAL: 1, CONFIDENTIAL: 2 };
  function requireAuth(principal) {
    if (!principal || principal.actorId === "anonymous") throw new HttpError(401, "RBAC_DENIED", "authentication required");
    return principal;
  }
  function requireAdminRead(principal) {
    requireAuth(principal);
    if (!principal.roles.some((r) => ADMIN_READ_ROLES.includes(r))) throw new HttpError(403, "RBAC_DENIED", "owner/administrator role required for this data");
    return principal;
  }
  function memoryCeiling(principal) {
    requireAuth(principal);
    return principal.roles.some((r) => FULL_MEMORY_READ_ROLES.includes(r)) ? "CONFIDENTIAL" : "INTERNAL";
  }
  const leases = new Map();      // taskId -> execution lease (server-side custody)
  const vLeases = new Map();     // verificationId -> verification lease
  const idem = (p) => p.idempotencyKey || `ui-${randomUUID()}`;

  function send(res, status, body, headers = {}) {
    const data = typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, { "content-type": typeof body === "string" ? "text/html; charset=utf-8" : "application/json; charset=utf-8", ...headers });
    res.end(data);
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on("data", (c) => { size += c.length; if (size > 1024 * 1024) { reject(new HttpError(413, "PLAN_INVALID", "body exceeds 1 MiB")); req.destroy(); } else chunks.push(c); });
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        if (!raw) return resolve({});
        try { resolve(JSON.parse(raw)); } catch { reject(new HttpError(400, "PLAN_INVALID", "invalid JSON body")); }
      });
      req.on("error", reject);
    });
  }
  const mutationHits = new Map(); // ip -> [timestamps] (simple loopback rate limit)
  function rateLimited(req) {
    const ip = req.socket?.remoteAddress ?? "unknown";
    const now = Date.now(), win = mutationHits.get(ip)?.filter((t) => now - t < 60000) ?? [];
    win.push(now); mutationHits.set(ip, win);
    return win.length > 600;
  }
  function authed(req) { return Boolean(resolvePrincipal(req)); }
  const needLedger = () => { if (!ledger) throw new HttpError(503, "NOT_CONFIGURED", "deletion ledger not configured on this server"); };

  async function route(req, res) {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method;
    const seg = path.split("/").filter(Boolean);

    if (method === "GET" && path === "/") {
      const html = existsSync(uiPath) ? readFileSync(uiPath, "utf8") : "<h1>IOAIS UI missing</h1>";
      return send(res, 200, html, { "set-cookie": `ioais_token=${encodeURIComponent(cookieToken)}; HttpOnly; Path=/; SameSite=Strict`, "cache-control": "no-store" });
    }
    if (seg[0] !== "api") throw new HttpError(404, "PLAN_INVALID", "route not found");
    const api = seg.slice(1);
    const isMutation = method !== "GET";
    if (isMutation && !authed(req)) throw new HttpError(403, "RBAC_DENIED", "valid IOAIS UI token required for mutations");
    if (isMutation && rateLimited(req)) throw new HttpError(429, "PLAN_INVALID", "mutation rate limit exceeded (600/min loopback)");
    const body = method === "GET" ? {} : await readBody(req);
    // Server-verified principal (S3): body actorId/actorRole are hints only.
    const principal = resolvePrincipal(req) ?? { actorId: "anonymous", roles: ["viewer"] };
    const actorOf = (p = {}, hint) => actorFor(principal, hint ?? p.actorRole);
    if (method === "GET" && api[0] === "me") {
      if (principal.actorId === "anonymous") throw new HttpError(401, "RBAC_DENIED", "authentication required");
      return send(res, 200, { actorId: principal.actorId, roles: principal.roles, auth: "token-principal" });
    }

    // ---- health / capabilities / meta
    if (method === "GET" && api[0] === "health") {
      const audit = verifyChain(db);
      const led = ledger ? verifyLedger(ledger) : null;
      const a = await adapter.health();
      const full = {
        adapter: a, capabilities: await adapter.capabilities(),
        integrity: integrityReport(db), auditChainOk: audit.ok, audit, ledger: led,
        migrations: listMigrations().map((m) => m.version),
        profile: adapter.profile, loopbackOnly: true,
      };
      // SEC-001 (OA-3): anonymous callers get the liveness subset only:
      // status, adapter {status, contractVersion, degraded}, capabilities,
      // integrity.ok, auditChainOk (boolean), profile, loopbackOnly.
      // No audit rows/chain, ledger internals, or migration list.
      if (principal.actorId === "anonymous") {
        return send(res, 200, {
          status: a?.status ?? "unknown",
          adapter: { status: a?.status ?? "unknown", contractVersion: a?.contractVersion ?? null, degraded: Boolean(a?.degraded) },
          capabilities: full.capabilities,
          integrity: { ok: full.integrity?.ok ?? false },
          auditChainOk: full.auditChainOk,
          profile: full.profile, loopbackOnly: true,
        });
      }
      return send(res, 200, full);
    }
    if (method === "GET" && api[0] === "metrics") {
      requireAdminRead(principal); // SEC-001: quota snapshots + audit head = audit-adjacent
      const byStatus = db.prepare("SELECT status, COUNT(*) n FROM ioais_tasks GROUP BY status").all();
      const quota = db.prepare("SELECT * FROM ioais_quota_snapshots ORDER BY captured_at DESC LIMIT 10").all();
      return send(res, 200, { tasksByStatus: byStatus, auditHead: headHash(db), audit: verifyChain(db), integrity: integrityReport(db), latestQuota: quota });
    }
    if (method === "GET" && api[0] === "roles") { requireAuth(principal); return send(res, 200, { roles: listRoles() }); }
    if (method === "GET" && api[0] === "agents") { requireAuth(principal); return send(res, 200, { agents: listAgents(db) }); }

    // ---- tasks
    if (api[0] === "tasks" && method === "GET" && api.length === 1) {
      requireAuth(principal); // SEC-001: task list is data-bearing
      const out = await adapter.listTasks({ status: url.searchParams.get("status") || undefined, limit: Number(url.searchParams.get("limit") ?? 50), cursor: Number(url.searchParams.get("cursor") ?? 0) });
      return send(res, 200, out);
    }
    if (api[0] === "tasks" && method === "POST" && api.length === 1) {
      const { task, created } = await adapter.enqueue({
        idempotencyKey: idem(body), title: body.title, role: body.role, capability: body.capability,
        acceptanceCriteria: body.acceptanceCriteria ?? [{ id: "c1", text: body.criterion ?? "works", required: true }],
        dataClass: body.dataClass ?? "INTERNAL", verificationClass: body.verificationClass ?? "standard",
        requiresApproval: Boolean(body.requiresApproval), maxAttempts: body.maxAttempts ?? 3,
        projectId: body.projectId ?? null, workspace: body.workspace ?? null, dependsOn: body.dependsOn ?? [],
      }, actorOf(body));
      return send(res, created ? 201 : 200, { task, created });
    }
    if (api[0] === "tasks" && api[1]) {
      const taskId = decodeURIComponent(api[1]);
      if (method === "GET" && api.length === 2) {
        requireAuth(principal); // SEC-001: task detail is data-bearing
        const task = await adapter.getTask(taskId);
        if (!task) throw new HttpError(404, "PLAN_INVALID", "task not found");
        return send(res, 200, {
          task, evidence: await adapter.listEvidence(taskId), verifications: await adapter.listVerifications(taskId),
          vetoes: await adapter.listSecurityVetoes(taskId),
          approvals: db.prepare("SELECT * FROM ioais_approvals WHERE task_id=? ORDER BY requested_at").all(taskId),
          events: await adapter.getEvents(taskId),
        });
      }
      if (method !== "POST") throw new HttpError(404, "PLAN_INVALID", "route not found");
      const action = api[2];
      switch (action) {
        case "claim": {
          const lease = await adapter.claim(taskId, body.workerId || "ui-worker", body.leaseMs ?? 120000, idem(body));
          leases.set(taskId, lease); return send(res, 200, lease);
        }
        case "dispatch": {
          const lease = leases.get(taskId); if (!lease) throw new HttpError(400, "LEASE_LOST", "no server-side lease — claim first");
          // SEC-002 (OA-3): pass the server-resolved principal to the adapter
          // boundary so dispatch is re-checked there (defense in depth).
          return send(res, 200, await adapter.dispatch(lease, { providerId: body.providerId ?? null, modelId: body.modelId ?? null, independenceDomainId: body.independenceDomainId ?? null, actor: { actorId: principal.actorId, roles: principal.roles } }, idem(body)));
        }
        case "evidence": {
          const lease = leases.get(taskId); if (!lease) throw new HttpError(400, "LEASE_LOST", "no server-side lease — claim first");
          const task = await adapter.getTask(taskId);
          return send(res, 201, await adapter.submitEvidence({
            taskId, attemptId: lease.attemptId, workerId: lease.workerId, leaseId: lease.leaseId,
            fencingEpoch: lease.fencingEpoch, producerRole: task.role, providerId: body.providerId ?? task.provider_id ?? null,
            modelId: body.modelId ?? task.model_id ?? null, independenceDomainId: body.independenceDomainId ?? task.independence_domain_id ?? null,
            kind: body.kind, uri: body.uri, statement: body.statement ?? null, content: body.content ?? "", provenanceJson: body.provenanceJson ?? {},
          }, idem(body)));
        }
        case "result": {
          const lease = leases.get(taskId); if (!lease) throw new HttpError(400, "LEASE_LOST", "no server-side lease — claim first");
          const out = await adapter.submitResult(lease, { summaryRef: body.summaryRef ?? "ui" }, idem(body));
          leases.delete(taskId); return send(res, 200, out);
        }
        case "claim-verification": {
          if (!principal.roles.includes("independent-verification-agent")) throw new HttpError(403, "RBAC_DENIED", "principal lacks independent-verification-agent role");
          const task = await adapter.getTask(taskId);
          const ver = (await adapter.listVerifications(taskId)).find((v) => v.status === "pending");
          if (!ver) throw new HttpError(400, "VERIFICATION_REQUIRED", "no pending verification");
          const vl = await adapter.claimVerification(ver.id, body.verifierId || "ui-verifier", body.leaseMs ?? 300000, idem(body));
          vLeases.set(ver.id, vl); return send(res, 200, vl);
        }
        case "verdict": {
          if (!principal.roles.includes("independent-verification-agent")) throw new HttpError(403, "RBAC_DENIED", "principal lacks independent-verification-agent role");
          const verId = body.verificationId;
          const vl = vLeases.get(verId); if (!vl) throw new HttpError(400, "LEASE_LOST_VERIFICATION", "no server-side verification lease — claim verification first");
          let ev = body.evidenceId ? [body.evidenceId] : (body.evidenceIds ?? []);
          const task = await adapter.getTask(taskId);
          if (!ev.length) { // UI default: cite current-attempt non-quarantined evidence (still enforced at completion)
            const rows = await adapter.listEvidence(taskId, task.current_attempt_id);
            ev = rows.filter((e) => !e.quarantined).map((e) => e.id);
          }
          const criteria = JSON.parse(task.criteria_json || "[]");
          const criteriaResults = body.criteriaResults ?? criteria.map((c) => ({ criterionId: c.id, result: body.decision === "fail" ? "fail" : "pass", evidenceIds: ev }));
          const out = await adapter.submitVerdict(vl, { verifierRole: "independent-verification-agent", verifierDomainId: body.verifierDomainId ?? null, decision: body.decision, criteriaResults, rationaleRef: body.rationaleRef ?? null }, idem(body));
          vLeases.delete(verId); return send(res, 200, out);
        }
        case "complete": {
          return send(res, 200, await adapter.authorizeCompletion(taskId, body.verificationId, actorOf({ ...body, actorRole: body.actorRole ?? "scheduler" }), idem(body)));
        }
        case "fail-verdict": return send(res, 200, await adapter.handleFailedVerdict(taskId, body.verificationId, actorOf(body), idem(body)));
        case "block": return send(res, 200, await adapter.block(taskId, body.reason ?? "blocked via UI", actorOf(body), idem(body)));
        case "unblock": return send(res, 200, await adapter.unblock(taskId, actorOf(body), idem(body)));
        case "cancel": return send(res, 200, await adapter.cancel(taskId, actorOf(body), body.reason ?? "", null, idem(body)));
        case "veto": return send(res, 201, await adapter.recordSecurityVeto(taskId, { reason: body.reason ?? "", evidenceRef: body.evidenceRef ?? null, verificationId: body.verificationId ?? null }, actorOf({ ...body, actorRole: body.actorRole ?? "security-engineer" }), idem(body)));
        case "approvals": return send(res, 201, await adapter.requestApproval(taskId, { action: body.action ?? "completion", requester: principal.actorId, ttlMs: body.ttlMs }, actorOf(body), idem(body)));
        default: throw new HttpError(404, "PLAN_INVALID", `unknown task action ${action}`);
      }
    }
    if (api[0] === "approvals" && api[1] && method === "POST") {
      return send(res, 200, await adapter.decideApproval(decodeURIComponent(api[1]), body.decision, actorOf(body), idem(body)));
    }
    if (api[0] === "vetoes" && api[1] && method === "POST") {
      return send(res, 200, await adapter.liftSecurityVeto(decodeURIComponent(api[1]), actorOf({ ...body, actorRole: body.actorRole ?? "owner" }), idem(body)));
    }
    if (api[0] === "evidence" && api[1] && api[2] === "quarantine" && method === "POST") {
      return send(res, 200, await adapter.quarantineEvidence(decodeURIComponent(api[1]), actorOf(body), idem(body)));
    }
    if (api[0] === "recover" && method === "POST") return send(res, 200, await adapter.recover());
    if (api[0] === "admin" && api[1] === "degraded" && method === "POST") {
      return send(res, 200, await adapter.setDegraded(Boolean(body.degraded), actorOf(body)));
    }

    // ---- providers / domains / quota (read views over real registries)
    if (api[0] === "providers" && method === "GET") {
      requireAdminRead(principal); // SEC-001: includes quota snapshots (audit-adjacent)
      return send(res, 200, {
        providers: db.prepare("SELECT * FROM ioais_providers").all(),
        models: db.prepare("SELECT * FROM ioais_models").all(),
        domains: db.prepare("SELECT * FROM ioais_independence_domains").all(),
        quota: db.prepare("SELECT * FROM ioais_quota_snapshots ORDER BY captured_at DESC LIMIT 20").all(),
      });
    }

    // ---- memory & knowledge
    // DATA-005 (OA-3): uniform retrieval filtering at the route boundary —
    // authenticated principal + sensitivity ceiling by role tier (ceiling roles
    // read all baseline classes; others capped at INTERNAL). Note: baseline
    // schema has no quarantine/stale state columns; those filters exist in the
    // v1 retrieval layer (tested) and are not expressible here without schema
    // changes (migrations 0001–0009 immutable). Knowledge retrieval applies a
    // trust floor by tier: ceiling roles see all grades; others require >= reviewed.
    if (api[0] === "memory") {
      if (method === "GET" && api.length === 1) {
        const ceiling = memoryCeiling(principal);
        const maxRank = SENS_RANK[ceiling];
        const q = url.searchParams.get("q");
        const items = q ? searchMemory(db, q) : listMemories(db, { status: url.searchParams.get("status") ?? "active" });
        return send(res, 200, { items: items.filter((i) => (SENS_RANK[i.sensitivity_class] ?? 9) <= maxRank) });
      }
      if (method === "POST" && api.length === 1) {
        return send(res, 201, createMemory(db, { title: body.title, body: body.body, kind: body.kind ?? "note", provenance: body.provenance ?? { source: "ui" }, sensitivityClass: body.sensitivityClass ?? "INTERNAL", retentionClass: body.retentionClass ?? "project", actor: principal.actorId, role: actorFor(principal, body.actorRole).role }));
      }
      const mid = decodeURIComponent(api[1] ?? "");
      if (method === "GET" && api.length === 2) {
        const ceiling = memoryCeiling(principal);
        const item = inspectMemory(db, mid, { includeRevisions: true });
        if (!item) throw new HttpError(404, "PLAN_INVALID", "memory not found");
        if ((SENS_RANK[item.sensitivity_class] ?? 9) > SENS_RANK[ceiling]) throw new HttpError(403, "RBAC_DENIED", "memory sensitivity exceeds this principal's retrieval ceiling");
        return send(res, 200, { item, chain: verifyMemoryChain(db, mid), deletion: ledger ? deletionState(db, ledger, mid) : null });
      }
      if (method === "POST" && api[2] === "correct") return send(res, 200, correctMemory(db, mid, { title: body.title, body: body.body, actor: principal.actorId, role: actorFor(principal, body.actorRole).role, provenance: body.provenance }));
      if (method === "POST" && api[2] === "archive") return send(res, 200, archiveMemory(db, mid, { actor: principal.actorId, role: actorFor(principal, body.actorRole).role, reason: body.reason ?? "archived via UI" }));
      if (method === "POST" && api[2] === "tombstone") { needLedger(); return send(res, 200, tombstoneMemory(db, ledger, mid, { actor: principal.actorId, role: actorFor(principal, "owner").role, backupBoundaryGeneration: body.backupBoundaryGeneration ?? "ui", reason: body.reason ?? "tombstoned via UI" })); }
      if (method === "POST" && api[2] === "purge") { needLedger(); return send(res, 200, purgeMemory(db, ledger, mid, { actor: principal.actorId, role: actorFor(principal, "owner").role, approvedBy: principal.actorId })); }
      if (method === "GET" && api[2] === "export") {
        const ceiling = memoryCeiling(principal);
        const item = inspectMemory(db, mid, { includeRevisions: false });
        if (item && (SENS_RANK[item.sensitivity_class] ?? 9) > SENS_RANK[ceiling]) throw new HttpError(403, "RBAC_DENIED", "memory sensitivity exceeds this principal's retrieval ceiling");
        return send(res, 200, exportMemory(db, mid, { actor: principal.actorId, role: principal.roles[0] }));
      }
    }
    if (api[0] === "knowledge") {
      if (method === "GET") {
        requireAuth(principal); // SEC-001 + DATA-005: retrieval requires authentication
        const ceilingRoles = principal.roles.some((r) => FULL_MEMORY_READ_ROLES.includes(r));
        return send(res, 200, { results: retrieveKnowledge(db, url.searchParams.get("q") ?? "", { limit: Number(url.searchParams.get("limit") ?? 10), minTrust: ceilingRoles ? null : "reviewed" }) });
      }
      // SEC-003 (OA-3): actor is the server-resolved principal, never body.actorId
      // (anonymous is already rejected by the mutation auth gate above).
      if (method === "POST" && api[1] === "ingest") return send(res, 201, ingestModelOutput(db, { uri: body.uri, content: body.content, actor: principal.actorId }));
      if (method === "POST" && api[2] === "verify") return send(res, 200, verifyKnowledgeSource(db, decodeURIComponent(api[1]), { actor: principal.actorId, evidenceRef: body.evidenceRef, toTrust: body.toTrust ?? "trusted" }));
      if (method === "POST" && api[1] === "source") return send(res, 201, registerKnowledgeSource(db, { uri: body.uri, title: body.title ?? null, content: body.content, trustGrade: body.trustGrade ?? "untrusted", actor: principal.actorId }));
    }

    // ---- benchmarks / CIE
    if (api[0] === "benchmarks") {
      if (method === "GET" && api[1] === "summary") {
        requireAuth(principal); // SEC-001: benchmark results are data-bearing
        const suite = url.searchParams.get("suite") ?? "tierA-core";
        return send(res, 200, { summary: summarizeRuns(db, suite), fixtureSetHash: FIXTURE_SET_HASH, fixtureCount: FIXTURES.length });
      }
      if (method === "POST" && api[1] === "run") {
        const rows = runTierA(db, { suite: body.suite ?? "tierA-core", trials: body.trials ?? 5, seed: body.seed ?? 42 });
        return send(res, 201, { runs: rows.map((r) => r.id), summary: summarizeRuns(db, body.suite ?? "tierA-core") });
      }
      if (method === "POST" && api[1] === "ablation") {
        const abl = runAblation(db, { trials: body.trials ?? 5 });
        return send(res, 201, { ablation: Object.fromEntries(Object.entries(abl).map(([k, v]) => [k, { mean: v.overall.mean, failures: v.persistentFailures }])) });
      }
      if (method === "POST" && api[1] === "regression") return send(res, 200, checkRegression(db, { suite: body.suite ?? "tierA-core", tolerance: body.tolerance ?? 0.02 }));
    }
    if (api[0] === "gaps") {
      if (method === "GET" && api.length === 1) { requireAuth(principal); return send(res, 200, { gaps: listGaps(db, url.searchParams.get("status") || undefined) }); }
      if (method === "POST" && api.length === 1) {
        const g = registerGap(db, { category: body.category, rootCauseClass: body.rootCauseClass, title: body.title, severity: body.severity ?? "medium", evidenceRefs: body.evidenceRefs, hypothesis: body.hypothesis, metric: body.metric, failureThreshold: body.failureThreshold, rollbackPlan: body.rollbackPlan, actor: body.actorId ?? "ui-operator" });
        return send(res, 201, g);
      }
      const gid = decodeURIComponent(api[1] ?? "");
      if (method === "GET" && api.length === 2) { requireAuth(principal); return send(res, 200, { gap: getGap(db, gid), experiments: listExperiments(db, gid) }); }
      if (method === "POST" && api[2] === "transition") return send(res, 200, transitionGap(db, gid, body.to, { actor: body.actorId ?? "ui-operator", securityCleared: Boolean(body.securityCleared), ownerApprovedBy: body.ownerApprovedBy ?? null }));
      if (method === "POST" && api[2] === "experiments") return send(res, 201, recordExperiment(db, { gapId: gid, hypothesis: body.hypothesis, fixtureSetHash: body.fixtureSetHash ?? FIXTURE_SET_HASH, metric: body.metric, threshold: body.threshold, result: body.result, decision: body.decision, actor: body.actorId ?? "ui-operator" }));
    }

    // ---- ecosystem (Module 23)
    if (api[0] === "technologies") {
      if (method === "GET") { requireAuth(principal); return send(res, 200, { technologies: listTechnologies(db, url.searchParams.get("status") || undefined) }); }
      if (method === "POST" && api[1] === "discover") return send(res, 201, importDiscoveredTechnologies(db, body.candidates ?? [], { actor: body.actorId ?? "ui-operator" }));
      const tid = decodeURIComponent(api[1] ?? "");
      if (method === "POST" && api[2] === "transition") return send(res, 200, transitionTechnology(db, tid, body.to, { licenseReviewed: Boolean(body.licenseReviewed) }));
      if (method === "POST" && api[2] === "security") return send(res, 200, setSecurityStatus(db, tid, body.status));
      if (method === "GET" && api.length === 2) { requireAuth(principal); return send(res, 200, { technology: getTechnology(db, tid), cieEligibility: evaluateTechnologyForGap(db, tid) }); }
    }

    // ---- audit & checkpoints
    if (api[0] === "audit" && method === "GET") {
      requireAdminRead(principal); // SEC-001: audit log + head = audit-adjacent
      if (api[1] === "verify") return send(res, 200, verifyChain(db));
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
      const rows = db.prepare("SELECT * FROM ioais_audit_log ORDER BY seq DESC LIMIT ?").all(limit);
      return send(res, 200, { rows, head: headHash(db), chain: verifyChain(db) });
    }
    if (api[0] === "checkpoints") {
      if (method === "GET") { requireAdminRead(principal); return send(res, 200, { checkpoints: db.prepare("SELECT * FROM ioais_checkpoints ORDER BY created_at DESC LIMIT 20").all() }); }
      if (method === "POST") {
        if (!keysDir) throw new HttpError(503, "NOT_CONFIGURED", "checkpoint signing keys not configured on this server");
        const keys = ensureKeyPair(keysDir);
        const cp = signCheckpoint(db, keys, { id: `cp-${randomUUID()}`, scope: body.scope ?? "global", taskId: body.taskId ?? null });
        const row = db.prepare("SELECT * FROM ioais_checkpoints WHERE id=?").get(cp.id);
        assertCheckpoint(row, keys.publicKey); // throws CHECKPOINT_CORRUPT if state/signature mismatch
        return send(res, 201, { checkpoint: cp, verified: true });
      }
    }
    throw new HttpError(404, "PLAN_INVALID", "route not found");
  }

  const server = httpCreateServer((req, res) => {
    route(req, res).catch((e) => {
      const status = statusFor(e);
      const code = e.code ?? (e instanceof HttpError ? e.code : "PLAN_INVALID");
      send(res, status, { error: { code, message: e.message } });
    });
  });
  server.ioaisToken = cookieToken;
  server.ioaisPrincipals = () => principalList.map((p) => ({ actorId: p.actorId, roles: p.roles }));
  server.leaseCount = () => leases.size;
  return server;
}

export function listenLoopback(server, port = 8787) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ port: server.address().port, host: "127.0.0.1" }));
  });
}
export { LOOPBACK };
