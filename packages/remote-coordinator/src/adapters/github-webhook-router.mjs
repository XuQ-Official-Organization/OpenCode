import { SENSITIVE_OPERATIONS } from "../ledger.mjs";
import { OPERATION_TOKEN_PERMISSIONS } from "../broker.mjs";

// GitHub webhook -> ledger association router (WS-06/WS-10): turns a
// verified, classified delivery ({ event, deliveryId, payload } from
// github-webhook.mjs) into exactly one ledger task per delivery, or an
// explicit ignored outcome. This is the caller's onEvent policy made
// concrete: the webhook processor guarantees signature validity and
// at-most-once handler invocation inside its replay window; this router
// adds idempotency-key dedup at the ledger layer so a redelivery after
// window expiry (or a second processor instance) still cannot create a
// duplicate task.
//
// Conservative association rules (fail toward ignored, never toward a
// task created from unvalidated data):
//   - push: refs/heads/* only (tags ignored), branch must be a safe ref
//     remainder, head sha must be 40/64-char hex, deleted branches
//     ignored. Repository identity (owner/name from full_name, numeric
//     id when present) is validated before anything is written.
//   - pull_request: action "opened" only, same-repository head only
//     (fork PRs ignored — a fork head is untrusted code by default).
//   - ping / every other event: ignored with a stable reason.
// Evidence: LEVEL 2 (real Ledger :memory: + processor integration in
// tests). No webhook is registered on a real App (G3-gated).

const SHA_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const SAFE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function parseFullName(fullName) {
  if (typeof fullName !== "string") return null;
  const parts = fullName.split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!SAFE_NAME_RE.test(owner) || !SAFE_NAME_RE.test(name)) return null;
  if (owner === "." || name === "." || owner.includes("..") || name.includes("..")) return null;
  return { owner, name };
}

function safeBranch(branch) {
  if (typeof branch !== "string" || branch.length === 0 || branch.length > 512) return false;
  if (branch.startsWith("/") || branch.endsWith("/") || branch.includes("..")) return false;
  if (/[\0-\x20\x7f~^:?*\[\\]/.test(branch)) return false;
  return true;
}

function repositoryIdentity(payload) {
  const repo = payload?.repository;
  if (!repo || typeof repo !== "object") return null;
  const parsed = parseFullName(repo.full_name);
  if (!parsed) return null;
  let repositoryId = null;
  if (repo.id !== undefined && repo.id !== null) {
    if (!Number.isSafeInteger(repo.id) || repo.id <= 0) return null;
    repositoryId = repo.id;
  }
  return { repoOwner: parsed.owner, repoName: parsed.name, repositoryId };
}

/**
 * Pure association extraction. Returns either
 *   { repoOwner, repoName, repositoryId, branch, baseCommit, eventKind }
 * or { ignored: true, reason } with a stable reason code.
 */
export function extractTaskAssociation({ event, payload } = {}) {
  if (!payload || typeof payload !== "object") return { ignored: true, reason: "malformed-payload" };
  const identity = repositoryIdentity(payload);
  if (!identity) return { ignored: true, reason: "invalid-repository" };

  if (event === "push") {
    if (payload.deleted === true) return { ignored: true, reason: "branch-deleted" };
    const ref = payload.ref;
    if (typeof ref !== "string" || !ref.startsWith("refs/heads/")) {
      return { ignored: true, reason: "not-a-branch-push" };
    }
    const branch = ref.slice("refs/heads/".length);
    if (!safeBranch(branch)) return { ignored: true, reason: "unsafe-branch" };
    if (typeof payload.after !== "string" || !SHA_RE.test(payload.after)) {
      return { ignored: true, reason: "invalid-head-sha" };
    }
    return { ...identity, branch, baseCommit: payload.after, eventKind: "push" };
  }

  if (event === "pull_request") {
    if (payload.action !== "opened") return { ignored: true, reason: "unsupported-action" };
    const pr = payload.pull_request;
    if (!pr || typeof pr !== "object") return { ignored: true, reason: "malformed-payload" };
    const headRepoFull = pr.head?.repo?.full_name;
    if (typeof headRepoFull !== "string" || headRepoFull !== payload.repository?.full_name) {
      return { ignored: true, reason: "cross-repository-head" };
    }
    const branch = pr.head?.ref;
    if (!safeBranch(branch)) return { ignored: true, reason: "unsafe-branch" };
    const sha = pr.head?.sha;
    if (typeof sha !== "string" || !SHA_RE.test(sha)) return { ignored: true, reason: "invalid-head-sha" };
    return { ...identity, branch, baseCommit: sha, eventKind: "pull_request_opened" };
  }

  if (event === "ping") return { ignored: true, reason: "ping" };
  return { ignored: true, reason: "unsupported-event" };
}

/**
 * Create the onEvent router. Options:
 *   ledger            (required) with createTask (sync SQLite or async D1)
 *   now               injectable clock (default Date.now)
 *   operation         ledger operation stamped on created tasks (default "webhook_push")
 *   taskIdFor         (association, deliveryId) => taskId (default `gh-<deliveryId>`)
 * Returns async ({ event, deliveryId, payload }) => result where result is
 *   { action: "created", taskId, state, branch, repoOwner, repoName }
 *   { action: "duplicate", taskId, state }
 *   { action: "ignored", reason }
 */
const ALLOWED_WEBHOOK_TASK_OPERATIONS = new Set([...Object.keys(OPERATION_TOKEN_PERMISSIONS), ...SENSITIVE_OPERATIONS]);

export function createGitHubEventRouter({ ledger, now = () => Date.now(), operation = "inspect", taskIdFor } = {}) {
  if (!ledger || typeof ledger.createTask !== "function") {
    throw new TypeError("GitHub event router requires a ledger with createTask");
  }
  if (typeof operation !== "string" || !ALLOWED_WEBHOOK_TASK_OPERATIONS.has(operation)) {
    throw new TypeError("GitHub event router operation must be a known least-privilege task operation");
  }
  const makeTaskId = taskIdFor ?? ((association, deliveryId) => `gh-${deliveryId}`);
  if (typeof makeTaskId !== "function") throw new TypeError("GitHub event router taskIdFor must be a function");

  return async function routeGitHubEvent({ event, deliveryId, payload } = {}) {
    if (typeof deliveryId !== "string" || deliveryId.trim() === "") {
      throw new TypeError("GitHub event router requires a deliveryId (processor guarantees one)");
    }
    const association = extractTaskAssociation({ event, payload });
    if (association.ignored) return { action: "ignored", reason: association.reason };

    const taskId = makeTaskId(association, deliveryId);
    if (typeof taskId !== "string" || taskId.trim() === "") {
      throw new TypeError("GitHub event router taskIdFor must return a non-empty string");
    }
    // Ledger-layer dedup: same deliveryId -> same idempotency key. The
    // pre-read covers the common redelivery-after-expiry case; the
    // ON CONFLICT(idempotency_key) DO NOTHING in createTask covers races.
    if (typeof ledger.getTask === "function") {
      const existing = await ledger.getTask(taskId);
      if (existing) return { action: "duplicate", taskId: existing.task_id ?? taskId, state: existing.state ?? null };
    }
    const created = await ledger.createTask({
      taskId,
      idempotencyKey: `gh-delivery-${deliveryId}`,
      repoOwner: association.repoOwner,
      repoName: association.repoName,
      repositoryId: association.repositoryId ?? undefined,
      branch: association.branch,
      baseCommit: association.baseCommit,
      operation,
    }, now());
    if (!created || created.taskId !== taskId || created.created === false) {
      return { action: "duplicate", taskId: created?.taskId ?? taskId, state: created?.state ?? null };
    }
    return {
      action: "created",
      taskId,
      state: created.state ?? "CREATED",
      branch: association.branch,
      repoOwner: association.repoOwner,
      repoName: association.repoName,
    };
  };
}
