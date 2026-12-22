// Webhook -> ledger association router tests: conservative extraction
// (branch pushes, same-repo PRs only), idempotent task creation per
// delivery, and end-to-end processor+router integration with a real
// Ledger. LEVEL 2 — no real GitHub delivery (G3-gated registration).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Ledger } from "../src/ledger.mjs";
import { extractTaskAssociation, createGitHubEventRouter } from "../src/adapters/github-webhook-router.mjs";
import { createGitHubWebhookProcessor } from "../src/adapters/github-webhook.mjs";

const T = 1_700_001_300_000;
const SHA = "a".repeat(40);
const REPO = { id: 101, full_name: "acme/widgets" };

const pushPayload = (over = {}) => ({
  ref: "refs/heads/main",
  after: SHA,
  deleted: false,
  repository: REPO,
  commits: [{ id: SHA }],
  ...over,
});

test("extractTaskAssociation: branch push happy path", () => {
  const a = extractTaskAssociation({ event: "push", payload: pushPayload() });
  assert.deepEqual(a, {
    repoOwner: "acme", repoName: "widgets", repositoryId: 101,
    branch: "main", baseCommit: SHA, eventKind: "push",
  });
  const nested = extractTaskAssociation({ event: "push", payload: pushPayload({ ref: "refs/heads/feature/x-y" }) });
  assert.equal(nested.branch, "feature/x-y");
});

test("extractTaskAssociation: refusal table (tags, deleted, bad sha, bad repo, unsafe branch)", () => {
  const cases = [
    [{ event: "push", payload: pushPayload({ ref: "refs/tags/v1" }) }, "not-a-branch-push"],
    [{ event: "push", payload: pushPayload({ deleted: true }) }, "branch-deleted"],
    [{ event: "push", payload: pushPayload({ after: "nothex" }) }, "invalid-head-sha"],
    [{ event: "push", payload: pushPayload({ after: "A".repeat(40) }) }, "invalid-head-sha"],
    [{ event: "push", payload: pushPayload({ repository: { full_name: "noslash" } }) }, "invalid-repository"],
    [{ event: "push", payload: pushPayload({ repository: { full_name: "a/b/c" } }) }, "invalid-repository"],
    [{ event: "push", payload: pushPayload({ repository: { id: -1, full_name: "acme/widgets" } }) }, "invalid-repository"],
    [{ event: "push", payload: pushPayload({ ref: "refs/heads/../main" }) }, "unsafe-branch"],
    [{ event: "push", payload: pushPayload({ ref: "refs/heads/" }) }, "unsafe-branch"],
    [{ event: "push", payload: pushPayload({ ref: "refs/heads/bad branch" }) }, "unsafe-branch"],
    [{ event: "ping", payload: pushPayload() }, "ping"],
    [{ event: "issues", payload: pushPayload() }, "unsupported-event"],
    [{ event: "push", payload: null }, "malformed-payload"],
    [{ event: "push", payload: {} }, "invalid-repository"],
  ];
  for (const [input, reason] of cases) {
    const a = extractTaskAssociation(input);
    assert.equal(a.ignored, true, JSON.stringify(input).slice(0, 80));
    assert.equal(a.reason, reason, JSON.stringify(input).slice(0, 80));
  }
});

test("extractTaskAssociation: pull_request opened same-repo only", () => {
  const pr = (over = {}) => ({
    action: "opened",
    repository: REPO,
    pull_request: { head: { ref: "feature-1", sha: SHA, repo: { full_name: "acme/widgets" } } },
    ...over,
  });
  const ok = extractTaskAssociation({ event: "pull_request", payload: pr() });
  assert.equal(ok.eventKind, "pull_request_opened");
  assert.equal(ok.branch, "feature-1");
  const fork = extractTaskAssociation({ event: "pull_request", payload: pr({ pull_request: { head: { ref: "x", sha: SHA, repo: { full_name: "evil/widgets" } } } }) });
  assert.equal(fork.reason, "cross-repository-head");
  const closed = extractTaskAssociation({ event: "pull_request", payload: pr({ action: "closed" }) });
  assert.equal(closed.reason, "unsupported-action");
  const badSha = extractTaskAssociation({ event: "pull_request", payload: pr({ pull_request: { head: { ref: "x", sha: "zzz", repo: { full_name: "acme/widgets" } } } }) });
  assert.equal(badSha.reason, "invalid-head-sha");
});

test("router creates one CREATED task per delivery and dedupes redelivery", async () => {
  const ledger = new Ledger(":memory:");
  const route = createGitHubEventRouter({ ledger, now: () => T });
  const r1 = await route({ event: "push", deliveryId: "del-1", payload: pushPayload() });
  assert.equal(r1.action, "created");
  const task = ledger.getTask("gh-del-1");
  assert.equal(task.state, "CREATED");
  assert.equal(task.repo_owner, "acme");
  assert.equal(task.repo_name, "widgets");
  assert.equal(task.repository_id, 101);
  assert.equal(task.branch, "main");
  assert.equal(task.base_commit, SHA);
  assert.equal(task.operation, "inspect");
  assert.equal(task.idempotency_key, "gh-delivery-del-1");

  const r2 = await route({ event: "push", deliveryId: "del-1", payload: pushPayload() });
  assert.equal(r2.action, "duplicate");
  assert.equal(r2.taskId, "gh-del-1");

  const r3 = await route({ event: "push", deliveryId: "del-2", payload: pushPayload() });
  assert.equal(r3.action, "created");
  assert.equal(r3.taskId, "gh-del-2");
});

test("concurrent duplicate deliveries create one task and exactly one task.create audit event", async () => {
  const ledger = new Ledger(":memory:");
  const route = createGitHubEventRouter({ ledger, now: () => T });
  const results = await Promise.all([
    route({ event: "push", deliveryId: "parallel-1", payload: pushPayload() }),
    route({ event: "push", deliveryId: "parallel-1", payload: pushPayload() }),
  ]);
  assert.equal(ledger.getTask("gh-parallel-1")?.task_id, "gh-parallel-1");
  assert.equal(ledger.auditEvents("task.create").length, 1);
  assert.equal(results.filter((r) => r.action === "created").length, 1);
  assert.equal(results.filter((r) => r.action === "duplicate").length, 1);
});

test("router ignored outcomes create nothing", async () => {
  const ledger = new Ledger(":memory:");
  const route = createGitHubEventRouter({ ledger, now: () => T });
  const r = await route({ event: "push", deliveryId: "del-tag", payload: pushPayload({ ref: "refs/tags/v9" }) });
  assert.deepEqual(r, { action: "ignored", reason: "not-a-branch-push" });
  assert.equal(ledger.getTask("gh-del-tag"), null);
});

test("router validates construction and deliveryId", async () => {
  assert.throws(() => createGitHubEventRouter({}), /ledger/);
  assert.throws(() => createGitHubEventRouter({ ledger: new Ledger(":memory:"), operation: "" }), /operation/);
  assert.throws(() => createGitHubEventRouter({ ledger: new Ledger(":memory:"), operation: "unrecognized_write" }), /known least-privilege/);
  const route = createGitHubEventRouter({ ledger: new Ledger(":memory:") });
  await assert.rejects(() => route({ event: "push", payload: pushPayload() }), TypeError);
  await assert.rejects(() => route({ event: "push", deliveryId: "  ", payload: pushPayload() }), TypeError);
});

test("custom taskIdFor + operation honoured; empty taskId refused", async () => {
  const ledger = new Ledger(":memory:");
  const route = createGitHubEventRouter({ ledger, now: () => T, operation: "pr_create", taskIdFor: (a, id) => `pr-${a.repoName}-${id}` });
  const r = await route({ event: "push", deliveryId: "d9", payload: pushPayload() });
  assert.equal(r.taskId, "pr-widgets-d9");
  assert.equal(ledger.getTask("pr-widgets-d9").operation, "pr_create");
  const bad = createGitHubEventRouter({ ledger: new Ledger(":memory:"), taskIdFor: () => "" });
  await assert.rejects(() => bad({ event: "push", deliveryId: "dx", payload: pushPayload() }), TypeError);
});

test("end-to-end: signed webhook through processor+router lands in ledger; bad signature creates nothing", async () => {
  const SECRET = "router-e2e-secret";
  const sign = (b) => `sha256=${createHmac("sha256", SECRET).update(b).digest("hex")}`;
  const ledger = new Ledger(":memory:");
  const results = [];
  const route = createGitHubEventRouter({ ledger, now: () => T });
  const processor = createGitHubWebhookProcessor({
    secret: SECRET,
    onEvent: async (e) => { results.push(await route(e)); },
  });
  const body = Buffer.from(JSON.stringify(pushPayload()));
  const headers = { "x-hub-signature-256": sign(body), "x-github-delivery": "e2e-1", "x-github-event": "push" };
  const ok = await processor.process({ headers, payload: body });
  assert.equal(ok.status, 200);
  assert.equal(results[0].action, "created");
  assert.equal(ledger.getTask("gh-e2e-1")?.state, "CREATED");

  // Same delivery again: processor dedup fires first.
  const dup = await processor.process({ headers, payload: body });
  assert.equal(dup.body.duplicate, true);
  assert.equal(results.length, 1);

  // Forged delivery: 401, router never invoked, no task.
  const forgedBody = Buffer.from(JSON.stringify(pushPayload({ ref: "refs/heads/pwned" })));
  const forged = await processor.process({
    headers: { "x-hub-signature-256": sign(body), "x-github-delivery": "e2e-2", "x-github-event": "push" },
    payload: forgedBody,
  });
  assert.equal(forged.status, 401);
  assert.equal(ledger.getTask("gh-e2e-2"), null);
  assert.equal(results.length, 1);
});


test("router defaults to read-only inspect; explicit push tasks require approval", async () => {
  const readLedger = new Ledger(":memory:");
  const readRoute = createGitHubEventRouter({ ledger: readLedger, now: () => T });
  await readRoute({ event: "push", deliveryId: "read-1", payload: pushPayload() });
  assert.equal(readLedger.validateAndAuthorize("gh-read-1", T).state, "SCHEDULED");

  const writeLedger = new Ledger(":memory:");
  const writeRoute = createGitHubEventRouter({ ledger: writeLedger, now: () => T, operation: "push" });
  await writeRoute({ event: "push", deliveryId: "write-1", payload: pushPayload() });
  assert.equal(writeLedger.validateAndAuthorize("gh-write-1", T).state, "PENDING_APPROVAL");
});
