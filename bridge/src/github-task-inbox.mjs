import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalTaskBytes, authorizeTaskAction } from "./task-envelope.mjs";
import { admitTaskEnvelope } from "./task-admission.mjs";
import { decryptTaskPayload, ENCRYPTED_TASK_SCHEMA } from "./task-payload-crypto.mjs";

const MAX_TASK_BODY_BYTES = 64 * 1024;
const TASK_FIELDS = ["schema", "id", "issuedAt", "expiresAt", "nonce", "action", "repository", "encryption"];

function parseTaskIssueBody(body, taskPrivateKey) {
  if (typeof body !== "string" || Buffer.byteLength(body, "utf8") > MAX_TASK_BODY_BYTES) {
    return { ok: false, reason: "task_body_invalid_or_too_large" };
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, reason: "task_body_not_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "task_body_invalid" };
  }
  const keys = Object.keys(parsed);
  if (keys.length !== TASK_FIELDS.length || TASK_FIELDS.some((key) => !keys.includes(key))) {
    return { ok: false, reason: "task_body_schema_invalid" };
  }
  if (parsed.schema !== ENCRYPTED_TASK_SCHEMA) {
    return { ok: false, reason: "task_body_schema_invalid" };
  }

  const metadata = {
    id: parsed.id,
    issuedAt: parsed.issuedAt,
    expiresAt: parsed.expiresAt,
    nonce: parsed.nonce,
    action: parsed.action,
    repository: parsed.repository,
  };
  try {
    const payload = decryptTaskPayload(metadata, parsed.encryption, taskPrivateKey);
    return { ok: true, task: { ...metadata, payload } };
  } catch {
    return { ok: false, reason: "task_payload_decryption_failed" };
  }
}

export class GitHubTaskInbox {
  constructor({
    apiClient,
    journal,
    taskStore,
    taskPrivateKey,
    repository,
    repositories,
    allowedActorIds,
    policy = {},
    nowImpl = () => Date.now(),
  }) {
    if (!apiClient || typeof apiClient.listTaskIssues !== "function" ||
        typeof apiClient.listIssueComments !== "function" ||
        typeof apiClient.createIssueComment !== "function") {
      throw new Error("task_inbox_api_client_required");
    }
    if (!journal || typeof journal.consume !== "function" || typeof journal.hasTaskId !== "function") {
      throw new Error("task_inbox_replay_journal_required");
    }
    if (!taskStore || typeof taskStore.put !== "function" ||
        typeof taskStore.get !== "function" || typeof taskStore.transition !== "function") {
      throw new Error("task_inbox_task_store_required");
    }
    if (typeof taskPrivateKey !== "string" || !taskPrivateKey.includes("PRIVATE KEY")) {
      throw new Error("task_inbox_private_key_required");
    }
    // Accept either the legacy singular `repository` or a `repositories`
    // inventory list. Tasks are only ever admitted from these repositories.
    const repositoryList = repositories !== undefined ? repositories : (repository ? [repository] : undefined);
    if (!Array.isArray(repositoryList) || repositoryList.length === 0 ||
        repositoryList.some((entry) => typeof entry !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(entry))) {
      throw new Error("task_inbox_repository_invalid");
    }
    if (!Array.isArray(allowedActorIds) || allowedActorIds.length === 0 ||
        allowedActorIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      throw new Error("task_inbox_actor_allowlist_required");
    }

    const pair = generateKeyPairSync("ed25519");
    this.publicKey = pair.publicKey.export({ type: "spki", format: "pem" });
    this.privateKey = pair.privateKey;
    this.taskPrivateKey = taskPrivateKey;
    this.apiClient = apiClient;
    this.journal = journal;
    this.taskStore = taskStore;
    this.repositories = [...new Set(repositoryList)];
    this.repository = this.repositories[0];
    this.allowedActorIds = new Set(allowedActorIds);
    this.policy = policy;
    this.nowImpl = nowImpl;
    this.closed = false;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.privateKey = null;
    this.publicKey = null;
    this.taskPrivateKey = null;
  }

  async pollOnce(page = 1) {
    if (this.closed) throw new Error("task_inbox_closed");
    const results = [];
    for (const repository of this.repositories) {
      const issues = await this.apiClient.listTaskIssues(repository, page);
      for (const issue of issues) results.push({ ...(await this.#processIssue(issue, repository)), repository });
    }
    return results;
  }

  async #processIssue(issue, repository) {
    if (!Number.isSafeInteger(issue?.number) || issue.number < 1) {
      return { status: "rejected", reason: "invalid_issue" };
    }
    if (!Number.isSafeInteger(issue?.user?.id) || !this.allowedActorIds.has(issue.user.id)) {
      return { issueNumber: issue.number, status: "rejected", reason: "actor_not_allowlisted" };
    }

    const parsed = parseTaskIssueBody(issue.body, this.taskPrivateKey);
    if (!parsed.ok) return { issueNumber: issue.number, status: "rejected", reason: parsed.reason };

    const task = parsed.task;
    if (task.action === "task.execute") {
      return { issueNumber: issue.number, taskId: task.id, status: "rejected", reason: "execution_action_disabled" };
    }
    if (task.action !== "task.plan") {
      return { issueNumber: issue.number, taskId: task.id, status: "rejected", reason: "task_action_not_supported" };
    }
    if (issue.title !== `AûXQént Task ${task.id}`) {
      return { issueNumber: issue.number, taskId: task.id, status: "rejected", reason: "task_title_not_generic_or_mismatched" };
    }
    // A task body found in one repository's issues must target that same
    // repository. (Outside-inventory targets keep the historical
    // repository_not_allowlisted reason via admission below.)
    if (task.repository !== repository && this.repositories.includes(task.repository)) {
      return { issueNumber: issue.number, taskId: task.id, status: "rejected", reason: "task_repository_mismatch" };
    }
    const unsignedEnvelope = {
      id: task.id,
      issuedAt: task.issuedAt,
      expiresAt: task.expiresAt,
      nonce: task.nonce,
      action: task.action,
      repository: task.repository,
      payload: task.payload,
    };
    const envelope = {
      ...unsignedEnvelope,
      signature: sign(null, canonicalTaskBytes(unsignedEnvelope), this.privateKey).toString("base64"),
    };

    const now = this.nowImpl();
    const admission = await admitTaskEnvelope(envelope, {
      verification: {
        publicKey: this.publicKey,
        allowedRepositories: this.repositories,
      },
      journal: this.journal,
      taskStore: this.taskStore,
      now,
    });

    const alreadyReceived = admission.reason === "replay_detected" &&
      this.journal.hasTaskId(task.id, now);
    if (!admission.accepted && !alreadyReceived) {
      return { issueNumber: issue.number, taskId: task.id, status: "rejected", reason: admission.reason };
    }

    const marker = `<!-- auxqent-bridge-task:${task.id}:received -->`;
    try {
      let acknowledged = false;
      for (let page = 1; page <= 20; page += 1) {
        const comments = await this.apiClient.listIssueComments(repository, issue.number, page);
        acknowledged = comments.some((comment) => typeof comment.body === "string" && comment.body.includes(marker));
        if (acknowledged || comments.length < 100) break;
      }
      if (!acknowledged) {
        await this.apiClient.createIssueComment(
          repository,
          issue.number,
          `${marker}\nAûXQént bridge durably received encrypted task ${task.id}. Agent execution remains disabled; queue-only handoff may add a plan prompt for manual review if explicitly enabled locally.`,
        );
      }
    } catch {
      return {
        issueNumber: issue.number,
        taskId: task.id,
        status: "received_ack_pending",
        executionAllowed: false,
      };
    }

    return {
      issueNumber: issue.number,
      taskId: task.id,
      status: alreadyReceived ? "already_received" : "received",
      executionAllowed: authorizeTaskAction(task.action, this.policy).allowed,
    };
  }
}

export { ENCRYPTED_TASK_SCHEMA };
