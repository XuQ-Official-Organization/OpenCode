import test from "node:test";
import assert from "node:assert/strict";
import { GitHubTaskInbox, ENCRYPTED_TASK_SCHEMA } from "../src/github-task-inbox.mjs";
import { generateTaskEncryptionKeypair, encryptTaskPayload } from "../src/task-payload-crypto.mjs";

const repository = "XuQ-Official-Organization/OpenCode";
const actorId = 342948820;
const now = 1_800_000_000_000;
const recipientKeys = generateTaskEncryptionKeypair();

function taskBody(overrides = {}) {
  const metadata = {
    id: "task_1234567890",
    issuedAt: now - 1000,
    expiresAt: now + 60_000,
    nonce: "nonce_1234567890123456",
    action: "task.plan",
    repository,
  };
  for (const key of ["id", "issuedAt", "expiresAt", "nonce", "action", "repository"]) {
    if (Object.hasOwn(overrides, key)) metadata[key] = overrides[key];
  }
  const payload = overrides.payload || { objective: "private plan objective", prompt: "do not expose this task prompt" };
  const encryption = encryptTaskPayload(metadata, payload, recipientKeys.publicKey);
  return JSON.stringify({
    schema: overrides.schema || ENCRYPTED_TASK_SCHEMA,
    ...metadata,
    encryption,
  });
}

function makeIssue(number, body, userId = actorId, titleOverride) {
  let id = "invalid";
  try { id = JSON.parse(body)?.id || id; } catch {}
  return {
    number,
    user: { id: userId },
    title: titleOverride || `AûXQént Task ${id}`,
    body,
  };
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
    apiClient, journal, taskStore, taskPrivateKey: recipientKeys.privateKey,
    repository, allowedActorIds, policy, nowImpl: () => now,
  });
  return { inbox, comments, created, journal, taskStore };
}

test("decrypts an allowlisted encrypted issue and acknowledges only after durable receipt", async () => {
  const body = taskBody();
  assert.equal(body.includes("private plan objective"), false);
  assert.equal(body.includes("do not expose this task prompt"), false);
  const { inbox, created, taskStore } = setup({
    issues: [makeIssue(42, body)],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.equal(result[0].executionAllowed, false);
  assert.equal(taskStore.get("task_1234567890").task.payload.prompt, "do not expose this task prompt");
  assert.equal(taskStore.get("task_1234567890").state, "received");
  assert.equal(created.length, 1);
  assert.match(created[0].body, /durably received encrypted task/);
  assert.equal(created[0].body.includes("do not expose this task prompt"), false);
});

test("rejects issue authors outside the numeric actor allowlist before decryption", async () => {
  const { inbox, created } = setup({
    issues: [makeIssue(43, taskBody(), 999999)],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "actor_not_allowlisted");
  assert.equal(created.length, 0);
});

test("rejects malformed and plaintext task issue bodies", async () => {
  const { inbox } = setup({
    issues: [
      makeIssue(44, "not-json"),
      makeIssue(45, JSON.stringify({ schema: "auxqent.task.v1", id: "task_1234567890" })),
    ],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "task_body_not_json");
  assert.equal(result[1].reason, "task_body_schema_invalid");
});

test("rejects encrypted task metadata for another repository", async () => {
  const { inbox, created } = setup({
    issues: [makeIssue(46, taskBody({ repository: "someone-else/other-repo" }))],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "repository_not_allowlisted");
  assert.equal(created.length, 0);
});

test("does not duplicate acknowledgements when an encrypted task is polled again", async () => {
  const issue = makeIssue(47, taskBody());
  const { inbox, created } = setup({ issues: [issue] });
  assert.equal((await inbox.pollOnce())[0].status, "received");
  assert.equal((await inbox.pollOnce())[0].status, "already_received");
  assert.equal(created.length, 1);
});

test("rejects task.execute before it can be persisted or queued", async () => {
  const { inbox, taskStore, created } = setup({
    issues: [makeIssue(48, taskBody({ action: "task.execute" }))],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "rejected");
  assert.equal(result[0].reason, "execution_action_disabled");
  assert.equal(taskStore.get("task_1234567890"), null);
  assert.equal(created.length, 0);
});

test("rejects unsupported task actions and unsupported encrypted schema", async () => {
  const unsupported = JSON.parse(taskBody());
  unsupported.action = "shell.exec";
  const { inbox } = setup({
    issues: [
      makeIssue(49, JSON.stringify(unsupported)),
      makeIssue(50, taskBody({ schema: "unknown.v9" })),
    ],
  });
  const results = await inbox.pollOnce();
  assert.equal(results[0].reason, "task_payload_decryption_failed");
  assert.equal(results[1].reason, "task_body_schema_invalid");
});

test("does not acknowledge when comment write fails; retry remains idempotent", async () => {
  const issue = makeIssue(51, taskBody());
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
  const inbox = new GitHubTaskInbox({
    apiClient, journal, taskStore, taskPrivateKey: recipientKeys.privateKey,
    repository, allowedActorIds: [actorId], nowImpl: () => now,
  });
  assert.equal((await inbox.pollOnce())[0].status, "received_ack_pending");
  fail = false;
  assert.equal((await inbox.pollOnce())[0].status, "already_received");
});

test("persists and finalizes decrypted payload before posting acknowledgement", async () => {
  const events = [];
  const taskStore = fakeTaskStore(events);
  const apiClient = {
    async listTaskIssues() { return [makeIssue(52, taskBody())]; },
    async listIssueComments() { events.push("read_comments"); return []; },
    async createIssueComment() { events.push("ack"); return { id: 1 }; },
  };
  const inbox = new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore, taskPrivateKey: recipientKeys.privateKey,
    repository, allowedActorIds: [actorId], nowImpl: () => now,
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.deepEqual(events, ["persist:task_1234567890", "transition:received", "read_comments", "ack"]);
});

test("requires an encrypted task store and a local private decryption key", () => {
  const apiClient = {
    async listTaskIssues() { return []; },
    async listIssueComments() { return []; },
    async createIssueComment() { return {}; },
  };
  assert.throws(() => new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore: fakeTaskStore(),
    repository, allowedActorIds: [actorId],
  }), /task_inbox_private_key_required/);
});

test("rejects plaintext task objectives in public issue titles", async () => {
  const { inbox } = setup({
    issues: [makeIssue(53, taskBody(), actorId, "Please implement my private feature request")],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "task_title_not_generic_or_mismatched");
});

test("searches older acknowledgement comment pages before creating a duplicate", async () => {
  const marker = "<!-- auxqent-bridge-task:task_1234567890:received -->";
  let pages = 0;
  let created = 0;
  const apiClient = {
    async listTaskIssues() { return [makeIssue(54, taskBody())]; },
    async listIssueComments(_repo, _issueNumber, page) {
      pages += 1;
      if (page === 1) return Array.from({ length: 100 }, (_, index) => ({ body: "ordinary comment " + index }));
      return [{ body: marker }];
    },
    async createIssueComment() { created += 1; return { id: 1 }; },
  };
  const inbox = new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore: fakeTaskStore(),
    taskPrivateKey: recipientKeys.privateKey, repository, allowedActorIds: [actorId],
    nowImpl: () => now,
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].status, "received");
  assert.equal(pages, 2);
  assert.equal(created, 0);
});

test("clears decryption key material and refuses polling after close", async () => {
  const { inbox } = setup();
  inbox.close();
  assert.equal(inbox.taskPrivateKey, null);
  assert.equal(inbox.privateKey, null);
  await assert.rejects(() => inbox.pollOnce(), /task_inbox_closed/);
});

test("polls multiple authorized repositories and binds each task to its issuing repository", async () => {
  const otherRepository = "elianssotero/scripts";
  const issuesByRepository = new Map([
    [repository, [makeIssue(61, taskBody({ id: "task_org_1234567890", nonce: "nonce_org_12345678901" }))]],
    [otherRepository, [
      makeIssue(62, taskBody({ id: "task_personal_001", repository: otherRepository, nonce: "nonce_personal_1234567" })),
      // Envelope targets the org repo but the issue lives in the personal
      // repo: cross-repository task bodies must be rejected pre-admission.
      makeIssue(63, taskBody({ id: "task_cross_12345678", nonce: "nonce_cross_12345678901" })),
    ]],
  ]);
  const comments = new Map();
  const apiClient = {
    async listTaskIssues(repo) { return issuesByRepository.get(repo) || []; },
    async listIssueComments(_repo, issueNumber) { return comments.get(issueNumber) || []; },
    async createIssueComment(repo, issueNumber, body) {
      comments.set(issueNumber, [...(comments.get(issueNumber) || []), { id: 1, body, repo }]);
      return { id: 1 };
    },
  };
  const inbox = new GitHubTaskInbox({
    apiClient, journal: fakeJournal(), taskStore: fakeTaskStore(),
    taskPrivateKey: recipientKeys.privateKey,
    repositories: [repository, otherRepository],
    allowedActorIds: [actorId], nowImpl: () => now,
  });
  const results = await inbox.pollOnce();
  assert.deepEqual(results.map((item) => [item.repository, item.status]), [
    [repository, "received"],
    [otherRepository, "received"],
    [otherRepository, "rejected"],
  ]);
  assert.equal(results[2].reason, "task_repository_mismatch");
  assert.equal(comments.get(62)[0].repo, otherRepository);
  assert.equal(comments.has(63), false);
});

test("rejects diagnostic actions until a diagnostic handler is implemented", async () => {
  const { inbox, taskStore } = setup({
    issues: [makeIssue(55, taskBody({ action: "diagnostic" }))],
  });
  const result = await inbox.pollOnce();
  assert.equal(result[0].reason, "task_action_not_supported");
  assert.equal(taskStore.get("task_1234567890"), null);
});
