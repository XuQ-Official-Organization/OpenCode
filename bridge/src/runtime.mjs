import { EncryptedCredentialStore } from "./credential-store.mjs";
import { EncryptedTaskStore } from "./encrypted-task-store.mjs";
import { ReplayJournal } from "./replay-journal.mjs";
import { GitHubAuthManager } from "./github-auth-manager.mjs";
import { GitHubApiClient } from "./github-api-client.mjs";
import { GitHubTaskInbox } from "./github-task-inbox.mjs";
import { GitHubTaskPoller } from "./github-task-poller.mjs";
import { OpenCodeV2Client } from "./opencode-v2-client.mjs";
import { validateBridgeConfig } from "./config.mjs";
import {
  inventoryFullNames,
  isRepositoryAuthorized,
  repositoryInventoryFromConfig,
  workspaceRepositoryFromConfig,
} from "./repository-inventory.mjs";
import { verifyWorkspaceRepository } from "./workspace-verification.mjs";
import { resolve, isAbsolute } from "node:path";
import { createHash } from "node:crypto";

export function defaultBridgePaths(homeDirectory) {
  if (typeof homeDirectory !== "string" || !isAbsolute(homeDirectory)) {
    throw new Error("bridge_home_directory_invalid");
  }
  const stateDirectory = resolve(homeDirectory, ".local", "state", "auxqent-bridge");
  return {
    credentialFile: resolve(stateDirectory, "credentials.enc"),
    taskFile: resolve(stateDirectory, "tasks.enc"),
    replayDirectory: resolve(stateDirectory, "replay"),
  };
}

export class BridgeRuntime {
  constructor({
    config,
    passphrase,
    credentialStore,
    taskStore,
    taskKeypair,
    journal,
    authManager,
    apiClient,
    openCodeClient,
    paths,
    workspaceVerifier,
    repositoryInventory = [],
    pollerOptions = {},
  }) {
    this.config = config;
    this.passphrase = passphrase;
    this.credentialStore = credentialStore;
    this.taskStore = taskStore;
    this.taskKeypair = taskKeypair;
    this.journal = journal;
    this.authManager = authManager;
    this.apiClient = apiClient;
    this.openCodeClient = openCodeClient;
    this.paths = paths;
    this.workspaceVerifier = workspaceVerifier;
    this.repositoryInventory = repositoryInventory;
    this.pollerOptions = pollerOptions;
    this.closed = false;
  }

  static async open({
    config,
    passphrase,
    paths,
    homeDirectory,
    fetchImpl = fetch,
    passwordProvider = async () => process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "",
    nowImpl = () => Date.now(),
    sleepImpl,
    onError,
    onCycle,
    workspaceVerifier = verifyWorkspaceRepository,
  }) {
    const validation = validateBridgeConfig(config);
    if (!validation.ok) throw new Error(validation.reason);
    if (typeof passphrase !== "string" || Buffer.byteLength(passphrase, "utf8") < 12) {
      throw new Error("bridge_passphrase_required");
    }
    const resolvedPaths = paths || defaultBridgePaths(homeDirectory);
    for (const path of Object.values(resolvedPaths)) {
      if (typeof path !== "string" || !isAbsolute(path)) throw new Error("bridge_state_path_invalid");
    }

    const credentialStore = new EncryptedCredentialStore(resolvedPaths.credentialFile);
    const taskStore = await EncryptedTaskStore.open(resolvedPaths.taskFile, passphrase);
    let taskKeypair;
    let journal;
    try {
      taskKeypair = await taskStore.getOrCreateTaskKeypair();
      journal = await ReplayJournal.open(resolvedPaths.replayDirectory);
    } catch (error) {
      taskStore.close();
      throw error;
    }

    const repositoryInventory = repositoryInventoryFromConfig(config.github);
    const authManager = new GitHubAuthManager({
      clientId: config.github.clientId,
      credentialStore,
      fetchImpl,
      nowImpl,
      sleepImpl,
    });
    const tokenProvider = () => authManager.getAccessToken(passphrase);
    const apiClient = new GitHubApiClient({
      tokenProvider,
      allowedRepositories: inventoryFullNames(repositoryInventory),
      fetchImpl,
    });
    const openCodeClient = new OpenCodeV2Client({
      baseUrl: config.opencode.baseUrl,
      passwordProvider,
      fetchImpl,
      allowQueueing: config.policy.allowQueueing,
      allowedDirectory: config.opencode.workspaceDirectory || undefined,
      allowedRepository: workspaceRepositoryFromConfig(config) || undefined,
    });

    return new BridgeRuntime({
      config,
      passphrase,
      credentialStore,
      taskStore,
      taskKeypair,
      journal,
      authManager,
      apiClient,
      openCodeClient,
      paths: resolvedPaths,
      workspaceVerifier,
      repositoryInventory,
      pollerOptions: { nowImpl, sleepImpl, onError, onCycle },
    });
  }

  #workspaceRepository() {
    return workspaceRepositoryFromConfig(this.config);
  }

  #requireWorkspaceRepository() {
    const repository = this.#workspaceRepository();
    if (!repository) throw new Error("workspace_repository_not_configured");
    return repository;
  }

  async enrollGitHub({ onDeviceCode, signal }) {
    this.#assertOpen();
    if (!this.config.github.clientId) throw new Error("github_app_client_id_not_configured");
    // Device Flow is intentionally not repository-scoped: the resulting
    // user token covers every installation the user authorized, and the
    // accessible repositories are discovered from those installations.
    const result = await this.authManager.enroll({
      passphrase: this.passphrase,
      onDeviceCode,
      signal,
    });
    // NOTE: enroll() persisted the encrypted credentials BEFORE discovery
    // runs here. A discovery failure therefore never loses the completed
    // browser authorization — rediscoverGitHubRepositories() can rerun
    // this verification later without another Device Flow.
    const verified = await this.#verifyDiscoveredEnrollment();
    return { ...result, ...verified };
  }

  /**
   * Recover a completed enrollment without Device Flow: load the saved
   * encrypted credentials (refreshing only if the access token expired,
   * via the existing rotation path) and rerun actor verification +
   * repository discovery. No device-code or token-exchange endpoints are
   * called for a still-valid saved credential. Missing saved credentials
   * fail closed with github_credentials_not_saved; only then is a fresh
   * authorization genuinely required.
   */
  async rediscoverGitHubRepositories() {
    this.#assertOpen();
    if (!this.config.github.clientId) throw new Error("github_app_client_id_not_configured");
    try {
      await this.authManager.getAccessToken(this.passphrase);
    } catch (error) {
      if (error?.message === "credential_store_not_found") {
        throw new Error("github_credentials_not_saved");
      }
      throw error;
    }
    const verified = await this.#verifyDiscoveredEnrollment();
    return { ...verified, recovered: true };
  }

  async #verifyDiscoveredEnrollment() {
    const actor = await this.apiClient.getAuthenticatedUser();
    const discovery = await this.apiClient.discoverAccessibleRepositories();
    const repositories = discovery.repositories;
    if (repositories.length === 0) {
      // Defensive: the API client already throws these distinguished
      // codes; keep the runtime fail-closed for any other client too.
      throw new Error(discovery.installations.length === 0
        ? "github_repository_discovery_no_installations"
        : "github_repository_discovery_no_repositories");
    }
    this.repositoryInventory = repositories;
    this.apiClient.setAllowedRepositories(inventoryFullNames(repositories));

    let repository = null;
    const workspaceRepository = this.#workspaceRepository();
    if (workspaceRepository) {
      if (!isRepositoryAuthorized(repositories, { fullName: workspaceRepository })) {
        throw new Error("github_workspace_repository_not_discovered");
      }
      repository = await this.apiClient.getRepositoryInfo(workspaceRepository);
      const entry = repositories.find((item) => item.fullName === workspaceRepository);
      if (repository.id !== entry.id || repository.fullName !== entry.fullName) {
        throw new Error("github_repository_identity_mismatch");
      }
      await this.apiClient.listTaskIssues(workspaceRepository, 1);
    }
    return {
      actor,
      repositories,
      installations: discovery.installations,
      repository,
      issuesReadAccessVerified: repository !== null,
    };
  }

  async ensureTaskLabel({ approved = false } = {}) {
    this.#assertOpen();
    const repository = this.#requireWorkspaceRepository();
    try {
      const label = await this.apiClient.getLabel(repository, "auxqent-task");
      return { exists: true, created: false, label: label.name };
    } catch (error) {
      if (error?.code !== "github_resource_not_found") throw error;
      if (approved !== true) return { exists: false, requiresApproval: true, label: "auxqent-task" };
      const label = await this.apiClient.createLabel(repository, "auxqent-task");
      return { exists: true, created: true, label: label.name };
    }
  }

  getTaskEncryptionPublicKey() {
    this.#assertOpen();
    return {
      publicKey: this.taskKeypair.publicKey,
      fingerprint: createHash("sha256").update(this.taskKeypair.publicKey, "utf8").digest("hex"),
    };
  }

  async publishTaskEncryptionKey({ approved = false } = {}) {
    this.#assertOpen();
    if (approved !== true) throw new Error("public_key_publish_approval_required");
    const key = this.getTaskEncryptionPublicKey();
    const title = "AûXQént Bridge Task Encryption Public Key " + key.fingerprint.slice(0, 12);
    const body = [
      "# AûXQént Bridge Task Encryption Public Key",
      "",
      "This issue contains a public encryption key only. It is safe to read and publish.",
      "Task payloads encrypted to this key can be decrypted only by the matching private key held in the bridge's encrypted local task store.",
      "",
      "Algorithm: X25519 + HKDF-SHA256 + AES-256-GCM",
      "Fingerprint (SHA-256): " + key.fingerprint,
      "",
      "Public key:",
      "-----BEGIN PUBLIC KEY-----",
      key.publicKey.replace(/-----BEGIN PUBLIC KEY-----\n|-----END PUBLIC KEY-----\n?/g, "").trim(),
      "-----END PUBLIC KEY-----",
    ].join("\n");
    return this.apiClient.createIssue(this.#requireWorkspaceRepository(), title, body);
  }

  async startPolling({ signal } = {}) {
    this.#assertOpen();
    if (!this.config.policy.allowTaskPolling) throw new Error("task_polling_capability_disabled");
    if (this.config.github.allowedActorIds.length === 0) throw new Error("github_actor_allowlist_empty");
    if (this.repositoryInventory.length === 0) throw new Error("github_repository_inventory_empty");
    const workspaceRepository = this.#workspaceRepository();
    if (this.config.policy.allowQueueing) {
      await this.workspaceVerifier(
        this.config.opencode.workspaceDirectory,
        this.#requireWorkspaceRepository(),
      );
    }

    const actor = await this.apiClient.getAuthenticatedUser();
    if (!this.config.github.allowedActorIds.includes(actor.id)) {
      throw new Error("github_authenticated_actor_not_allowlisted");
    }
    if (workspaceRepository) {
      await this.apiClient.getLabel(workspaceRepository, "auxqent-task");
      await this.apiClient.listTaskIssues(workspaceRepository, 1);
    }

    const inbox = new GitHubTaskInbox({
      apiClient: this.apiClient,
      journal: this.journal,
      taskStore: this.taskStore,
      taskPrivateKey: this.taskKeypair.privateKey,
      repositories: inventoryFullNames(this.repositoryInventory),
      allowedActorIds: this.config.github.allowedActorIds,
      nowImpl: this.pollerOptions.nowImpl,
    });
    const poller = new GitHubTaskPoller({
      inbox,
      baseIntervalMs: this.config.polling.intervalMs,
      maxBackoffMs: this.config.polling.maxBackoffMs,
      sleepImpl: this.pollerOptions.sleepImpl,
      onError: this.pollerOptions.onError,
      onCycle: async (event) => {
        const handoff = await this.queuePendingTasks();
        await this.pollerOptions.onCycle?.({ ...event, ...handoff });
      },
    });
    await this.authManager.getAccessToken(this.passphrase);
    try {
      return await poller.run({ signal });
    } finally {
      inbox.close();
    }
  }

  async queuePendingTasks() {
    this.#assertOpen();
    if (!this.config.policy.allowQueueing) return { queued: 0, skipped: 0 };
    const pending = this.taskStore.listPending(this.pollerOptions.nowImpl?.() ?? Date.now());
    let queued = 0;
    let skipped = 0;
    for (const entry of pending) {
      if (entry.task.action !== "task.plan") {
        skipped += 1;
        continue;
      }
      try {
        await this.queueTask(entry.task.id, { approved: true });
        queued += 1;
      } catch (error) {
        skipped += 1;
        await this.pollerOptions.onError?.({
          code: typeof error?.message === "string" ? error.message : "opencode_queue_failed",
          retryInMs: this.config.polling.intervalMs,
        });
      }
    }
    return { queued, skipped };
  }

  async queueTask(taskId, { approved = false } = {}) {
    this.#assertOpen();
    if (!this.config.policy.allowQueueing) throw new Error("task_queue_capability_disabled");
    if (approved !== true) throw new Error("task_queue_approval_required");
    const entry = this.taskStore.get(taskId);
    if (!entry || entry.state !== "received") throw new Error("task_not_pending");
    // Per-task repository authorization, independent of queue policy: the
    // task's repository must be in the discovered inventory, and queueing
    // additionally requires it to be the repository bound to the local
    // OpenCode workspace.
    if (!isRepositoryAuthorized(this.repositoryInventory, { fullName: entry.task.repository })) {
      throw new Error("task_repository_not_authorized");
    }
    const workspaceRepository = this.#requireWorkspaceRepository();
    if (entry.task.repository !== workspaceRepository) {
      throw new Error("task_repository_workspace_mismatch");
    }
    await this.workspaceVerifier(this.config.opencode.workspaceDirectory, workspaceRepository);
    const queued = await this.openCodeClient.queueTask(entry.task, { approved: true });
    await this.taskStore.transition(taskId, "queued", {
      sessionId: queued.sessionId,
      messageId: queued.messageId,
    });
    return { ...queued, taskId, state: "queued" };
  }

  async cancelQueuedTask(taskId) {
    this.#assertOpen();
    const entry = this.taskStore.get(taskId);
    if (!entry || entry.state !== "queued") throw new Error("task_not_queued");
    await this.openCodeClient.cancelPendingPrompt(entry.sessionId, entry.messageId);
    await this.taskStore.transition(taskId, "cancelled");
    return { taskId, state: "cancelled" };
  }

  listPendingTasks(now = Date.now()) {
    this.#assertOpen();
    return this.taskStore.listPending(now).map((entry) => ({
      id: entry.task.id,
      action: entry.task.action,
      repository: entry.task.repository,
      expiresAt: entry.task.expiresAt,
      state: entry.state,
    }));
  }

  status() {
    this.#assertOpen();
    return {
      githubClientConfigured: Boolean(this.config.github.clientId),
      githubActorAllowlistCount: this.config.github.allowedActorIds.length,
      authorizedRepositoryCount: this.repositoryInventory.length,
      workspaceRepository: this.#workspaceRepository(),
      opencodeEndpointConfigured: Boolean(this.config.opencode.baseUrl),
      workspaceConfigured: Boolean(this.config.opencode.workspaceDirectory),
      taskPollingEnabled: this.config.policy.allowTaskPolling,
      taskQueueEnabled: this.config.policy.allowQueueing,
      taskExecutionEnabled: false,
      pendingTaskCount: this.taskStore.listPending().length,
      taskEncryptionKeyFingerprint: this.getTaskEncryptionPublicKey().fingerprint,
    };
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.authManager.dispose();
    this.apiClient.tokenProvider = async () => { throw new Error("bridge_runtime_closed"); };
    this.openCodeClient.passwordProvider = async () => "";
    this.taskStore.close();
    await this.journal.close();
    this.taskKeypair = null;
    this.passphrase = null;
  }

  #assertOpen() {
    if (this.closed) throw new Error("bridge_runtime_closed");
  }
}
