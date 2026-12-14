import test from "node:test";
import assert from "node:assert/strict";
import { GitHubTaskInbox, ISSUE_SCHEMA } from "../src/github-task-inbox.mjs";

const repository = "XuQ-Official-Organization/OpenCode";
const actorId = 342948820;
const now = 1_800_000_000_000;

function taskBody(overrides = {}) {
  return JSON.stringify({
    schema: ISSUE_SCHEMA,
    id: "task_1234567890",
    issuedAt: now - 1000,
    expiresAt: now + 60_000,
    nonce: "nonce_1234567890123456",
    action: "task.plan",
    repository,
    payload: { objective: "prepare a plan" },
    ...overrides,
  });
}

function fakeJournal() {
  const entries = new Map();
  return {
    async consume({ id, nonce, expiresAt }, acceptedAt) {
      if (entries.has(id) || [...entries.values()].some((entry) => entry.nonce === nonce)) {
        return { accepted: false, reason: "replay_detected" };
      }
      entries.set(id, { nonce, expiresAt, acceptedAt });
      return { accepted: true };
    },
    hasTaskId(id, time) {
      const entry = entries.get(id);
      return Boolean(entry && entry.expiresAt > time);
    },
  };
}

function fakeTaskStore(events = []) {
  const entries = new Map();
  return {
    async put(task) {
      events.push("persist:" + task.id);
      const existing = entries.get(task.id);
      if (existing && JSON.stringify(existing.task) !== JSON.stringify(task)) throw Error("conflict");
      if (!existing) entries.set(task.id, { task, state: "staged" });
      return { stored: !existing, existing: Boolean(existing) };
    },
    get(id) { return entries.get(id) || null; },
    async transition(id, state) {
      events.push("transition:" + state);
      const entry = entries.get(id);
      if (!entry) throw Error("missing");
      entry.state = state;
      return entry;
    },
  };
}

function setup({ issues = [], allowedActorIds = [actorId], journal = fakeJournal(), policy = {}, taskStore = fakeTaskStore() } = {}) {
  const comments = new Map();
  const created = [];
  const apiClient = {
    async listTaskIssues() { return issues; },
    async listIssueComments(_repo, issueNumber) { return comments.get(issueNumber) || []; },
    async createIssueComment(_repo, issueNumber, body) {
      const entry = { id: created.length + 1, body };
      created.push(entry);
      comments.set(issueNumber, [...(comments.get(issueNumber) || []), entry]);
      return { id: entry.id };
    },
  };
  const inbox = new GitHubTaskInbox({
    apiClient, journal, taskStore, repository, allowedActorIds, policy, nowImpl: () => now,
  });
  return { inbox, comments, created, journal, taskStore };
}

test("admits an allowlisted issue and acknowledges only after durable receipt", async () => {
  const { inbox, created, taskStore } = setup({
    issues: [{ number: 42, user: { id: actorId }, body: taskBody() }],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.equal(result[0].executionAllowed, false);
  assert.equal(taskStore.get("task_1234567890").state, "received");
  assert.equal(created.length, 1);
  assert.match(created[0].body, /durably received/);
  assert.match(created[0].body, /Execution is disabled/);
});

test("rejects issue authors outside the numeric actor allowlist", async () => {
  const { inbox, created } = setup({
    issues: [{ number: 43, user: { id: 999999 }, body: taskBody() }],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "actor_not_allowlisted");
  assert.equal(created.length, 0);
});

test("rejects malformed task issue bodies", async () => {
  const { inbox } = setup({
    issues: [{ number: 44, user: { id: actorId }, body: "not-json" }],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "task_body_not_json");
});

test("rejects a task for another repository", async () => {
  const { inbox, created } = setup({
    issues: [{ number: 45, user: { id: actorId }, body: taskBody({ repository: "someone-else/other-repo" }) }],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "repository_not_allowlisted");
  assert.equal(created.length, 0);
});

test("does not duplicate acknowledgements when a task is polled again", async () => {
  const issue = { number: 46, user: { id: actorId }, body: taskBody() };
  const { inbox, created } = setup({ issues: [issue] });
  assert.equal((await inbox.pollOnce())[0].status, "received");
  assert.equal((await inbox.pollOnce())[0].status, "already_received");
  assert.equal(created.length, 1);
});

test("reports accepted tasks as execution-disabled by default", async () => {
  const { inbox } = setup({
    issues: [{ number: 47, user: { id: actorId }, body: taskBody({ action: "task.execute" }) }],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.equal(result[0].executionAllowed, false);
});

test("rejects unknown actions and unsupported task schema", async () => {
  const { inbox } = setup({
    issues: [
      { number: 48, user: { id: actorId }, body: taskBody({ action: "shell.exec" }) },
      { number: 49, user: { id: actorId }, body: taskBody({ schema: "unknown.v9" }) },
    ],
  });
  const results = await inbox.pollOnce();
  assert.equal(results[0].reason, "unsupported_action");
  assert.equal(results[1].reason, "task_body_schema_invalid");
});

test("does not acknowledge when comment write fails; retry remains idempotent", async () => {
  const issue = { number: 50, user: { id: actorId }, body: taskBody() };
  let fail = true;
  const journal = fakeJournal();
  const apiClient = {
    async listTaskIssues() { return [issue]; },
    async listIssueComments() { return []; },
    async createIssueComment() {
      if (fail) throw Error("network unavailable");
      return { id: 1 };
    },
  };
  const taskStore = fakeTaskStore();
  const inbox = new GitHubTaskInbox({ apiClient, journal, taskStore, repository, allowedActorIds: [actorId], nowImpl: () => now });
  assert.equal((await inbox.pollOnce())[0].status, "received_ack_pending");
  fail = false;
  assert.equal((await inbox.pollOnce())[0].status, "already_received");
});

test("persists and finalizes the task payload before posting the GitHub acknowledgement", async () => {
  const events = [];
  const taskStore = fakeTaskStore(events);
  const apiClient = {
    async listTaskIssues() { return [{ number: 51, user: { id: actorId }, body: taskBody() }]; },
    async listIssueComments() { events.push("read_comments"); return []; },
    async createIssueComment() { events.push("ack"); return { id: 1 }; },
  };
  const inbox = new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore, repository,
    allowedActorIds: [actorId], nowImpl: () => now,
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.deepEqual(events, ["persist:task_1234567890", "transition:received", "read_comments", "ack"]);
});

test("requires an encrypted task store with lifecycle methods", () => {
  const apiClient = {
    async listTaskIssues() { return []; },
    async listIssueComments() { return []; },
    async createIssueComment() { return {}; },
  };
  assert.throws(() => new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore: { async put() {} },
    repository, allowedActorIds: [actorId],
  }), /task_inbox_task_store_required/);
});
