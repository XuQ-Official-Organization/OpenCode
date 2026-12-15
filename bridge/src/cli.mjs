#!/usr/bin/env node
import process from "node:process";
import { homedir } from "node:os";
import { lstat } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { stdin, stdout, stderr } from "node:process";
import { EncryptedCredentialStore } from "./credential-store.mjs";
import { inspectOpenCode } from "./doctor.mjs";
import { OpenCodeV2Client } from "./opencode-v2-client.mjs";
import { BridgeRuntime, defaultBridgePaths } from "./runtime.mjs";
import { DEFAULT_CONFIG, defaultConfigPath, loadBridgeConfig, saveBridgeConfig } from "./config.mjs";
import { getWorkspaceRepositoryOrigin, verifyWorkspaceRepository } from "./workspace-verification.mjs";
import { resolveWorkspaceSelection } from "./workspace-discovery.mjs";
import {
  inventoryFullNames,
  repositoryInventoryFromConfig,
  serializeRepositoryInventory,
  workspaceRepositoryFromConfig,
} from "./repository-inventory.mjs";
import { diagnoseGitHubInstallations } from "./installation-diagnostic.mjs";
import { readHiddenInput } from "./terminal-input.mjs";
import { resetBridgeState } from "./state-reset.mjs";

const HOME = homedir();
const CONFIG_PATH = defaultConfigPath(HOME);
const PATHS = defaultBridgePaths(HOME);

async function line(prompt) {
  const rl = createInterface({ input: stdin, output: stdout });
  try { return (await rl.question(prompt)).trim(); }
  finally { rl.close(); }
}

const secret = (prompt) => readHiddenInput(prompt, { input: stdin, output: stderr });
async function loadConfigOrDefault() {
  try { return await loadBridgeConfig(CONFIG_PATH); }
  catch (error) {
    if (error?.message === "bridge_config_missing_or_invalid") return structuredClone(DEFAULT_CONFIG);
    throw error;
  }
}

async function fileExists(path) {
  try { const info = await lstat(path); return info.isFile() && !info.isSymbolicLink(); }
  catch { return false; }
}

async function openRuntime(config, passwordOverride) {
  const passphrase = await secret("Bridge passphrase (input hidden): ");
  let password = passwordOverride || process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "";
  if (!password) {
    const diagnostic = await inspectOpenCode({ baseUrl: config.opencode.baseUrl, username: "opencode", password: "" });
    if (diagnostic.status === "authentication_required") {
      password = await secret("OpenCode server password (input hidden): ");
    }
  }
  return BridgeRuntime.open({
    config,
    passphrase,
    paths: PATHS,
    passwordProvider: async () => password,
    onError: async (event) => stderr.write(`Poll warning: ${event.code}; retry in ${Math.ceil(event.retryInMs / 1000)}s\n`),
    onCycle: async (event) => {
      if (event.received > 0) stdout.write(`Received ${event.received} valid task item(s).\n`);
      if (event.rejected > 0) stdout.write(`Rejected ${event.rejected} invalid or unauthorized task item(s).\n`);
      if (event.queued > 0) stdout.write(`Queued ${event.queued} plan prompt(s) in OpenCode; the agent was not started.\n`);
      if (event.skipped > 0) stdout.write(`Skipped ${event.skipped} task item(s) pending a supported action or successful handoff.\n`);
    },
  });
}

async function commandResetState() {
  stdout.write("This removes encrypted GitHub credentials, queued tasks, the private task key, and replay history.\n");
  stdout.write("The bridge config is preserved. GitHub App authorization is not revoked.\n");
  const confirmation = await line('Type "RESET ENCRYPTED BRIDGE STATE" to continue: ');
  const result = await resetBridgeState(PATHS, { homeDirectory: HOME, confirmation });
  if (!result.reset) {
    stdout.write("No encrypted bridge state was found; no changes made.\n");
    return;
  }
  stdout.write("Encrypted bridge state reset. Reconnect and publish/share the new public task key before enabling polling.\n");
  stdout.write("If the old GitHub App authorization must be revoked, revoke it separately in GitHub Settings.\n");
}

async function commandInit() {
  try {
    await lstat(CONFIG_PATH);
    throw new Error("config_already_exists");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await saveBridgeConfig(CONFIG_PATH, structuredClone(DEFAULT_CONFIG));
  stdout.write(`Created private bridge config: ${CONFIG_PATH}\n`);
  stdout.write("Polling, queueing, and execution remain disabled.\n");
}

async function commandStatus() {
  const config = await loadConfigOrDefault();
  stdout.write("AûXQént Bridge status\n");
  stdout.write(`Config: ${await fileExists(CONFIG_PATH) ? "present" : "not initialized"}\n`);
  stdout.write(`GitHub App Client ID: ${config.github.clientId ? "configured" : "not configured"}\n`);
  stdout.write(`GitHub actor allowlist: ${config.github.allowedActorIds.length} actor(s)\n`);
  const inventory = repositoryInventoryFromConfig(config.github);
  stdout.write(`Authorized GitHub repositories: ${inventory.length}${inventory.length ? " (" + inventoryFullNames(inventory).join(", ") + ")" : ""}\n`);
  stdout.write(`Encrypted credentials: ${await fileExists(PATHS.credentialFile) ? "present" : "not enrolled"}\n`);
  stdout.write(`Encrypted task store: ${await fileExists(PATHS.taskFile) ? "present" : "not initialized"}\n`);
  stdout.write(`OpenCode workspace: ${config.opencode.workspaceDirectory ? "configured" : "not configured"}\n`);
  stdout.write(`OpenCode workspace repository: ${workspaceRepositoryFromConfig(config) || "not configured"}\n`);
  stdout.write(`GitHub polling: ${config.policy.allowTaskPolling ? "enabled" : "disabled"}\n`);
  stdout.write(`OpenCode queueing: ${config.policy.allowQueueing ? "enabled" : "disabled"}\n`);
  stdout.write("Agent execution: disabled\n");
}

async function commandConfigure() {
  const config = await loadConfigOrDefault();
  const clientId = await line(`GitHub App Client ID [${config.github.clientId || "not set"}]: `);
  if (clientId) config.github.clientId = clientId;

  const baseUrl = await line(`OpenCode server URL [${config.opencode.baseUrl}]: `);
  if (baseUrl) config.opencode.baseUrl = baseUrl;

  let password = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "";
  let result = await inspectOpenCode({ baseUrl: config.opencode.baseUrl, username: "opencode", password });
  if (result.status === "authentication_required" && !password) {
    password = await secret("OpenCode server password (input hidden): ");
    result = await inspectOpenCode({ baseUrl: config.opencode.baseUrl, username: "opencode", password });
  }
  if (!result.reachable || result.status !== "healthy" || result.versionFamily !== "v2") {
    throw new Error("opencode_v2_server_not_ready:" + result.status);
  }

  const client = new OpenCodeV2Client({
    baseUrl: config.opencode.baseUrl,
    passwordProvider: async () => password,
  });
  const location = await client.getLocation();
  if (typeof location?.directory !== "string" || !location.directory.startsWith("/")) {
    throw new Error("opencode_workspace_discovery_failed");
  }
  stdout.write(`Detected OpenCode workspace: ${location.directory}\n`);
  stdout.write("That is the server's default directory. When the server runs as a service it may be a service directory, not a Git checkout. Press Enter to use it, or type the absolute path of a local clone of the repository instead.\n");
  const requestedWorkspace = await line(`Workspace directory [${location.directory}]: `);
  let workspaceDirectory;
  try {
    workspaceDirectory = resolveWorkspaceSelection({
      detectedDirectory: location.directory,
      requestedDirectory: requestedWorkspace,
    });
  } catch (error) {
    stdout.write(`Workspace selection rejected (${error.message}).\n`);
    throw error;
  }
  const useWorkspace = await line(`Use this exact workspace (${workspaceDirectory})? Type YES: `);
  if (useWorkspace !== "YES") throw new Error("workspace_confirmation_required");
  const resolvedLocation = await client.getLocation(workspaceDirectory);
  if (resolvedLocation?.directory !== workspaceDirectory) {
    throw new Error("opencode_workspace_location_mismatch");
  }
  // The workspace binds to whichever authorized repository it really is.
  // Before first enrollment the acceptable set is the legacy seed (if any);
  // after discovery it is the full inventory. Membership in the discovered
  // installations is enforced again at enrollment and on every task.
  const acceptableRepositories = inventoryFullNames(repositoryInventoryFromConfig(config.github));
  let verifiedRepository;
  try {
    const actualRepository = await getWorkspaceRepositoryOrigin(workspaceDirectory);
    const canonical = acceptableRepositories.find((entry) =>
      entry.toLowerCase() === actualRepository.toLowerCase());
    if (acceptableRepositories.length > 0 && !canonical) {
      throw new Error("workspace_origin_repository_mismatch");
    }
    verifiedRepository = canonical || actualRepository;
    await verifyWorkspaceRepository(workspaceDirectory, verifiedRepository);
  } catch (error) {
    const example = acceptableRepositories[0] || "OWNER/REPO";
    stdout.write(
      `Workspace verification failed (${error.message}). ` +
      `The workspace must be a Git checkout whose origin is an authorized repository` +
      `${acceptableRepositories.length ? ` (${acceptableRepositories.join(", ")})` : ""}, for example:\n` +
      `  git clone https://github.com/${example}.git ~/work/OpenCode\n` +
      "Then rerun configure and enter that directory. Repository identity is never fabricated or weakened.\n",
    );
    throw error;
  }
  stdout.write(`Verified workspace Git origin: ${verifiedRepository}.\n`);
  config.opencode.workspaceDirectory = workspaceDirectory;
  config.opencode.workspaceRepository = verifiedRepository;
  await saveBridgeConfig(CONFIG_PATH, config);
  stdout.write("Configuration saved. Polling and queueing remain disabled.\n");
  if (password) stdout.write("OpenCode password was held in memory for this setup step; it was not written to config.\n");
  return password;
}

async function commandEnroll() {
  const config = await loadBridgeConfig(CONFIG_PATH);
  if (!config.github.clientId) throw new Error("github_app_client_id_not_configured");
  let first;
  if (await fileExists(PATHS.taskFile)) {
    first = await secret("Enter your existing bridge passphrase (input hidden): ");
  } else {
    first = await secret("Choose a bridge passphrase (12+ bytes; input hidden): ");
    const second = await secret("Re-enter bridge passphrase: ");
    if (first !== second) throw new Error("passphrases_do_not_match");
  }
  const runtime = await BridgeRuntime.open({
    config, passphrase: first, paths: PATHS,
    passwordProvider: async () => process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "",
  });
  try {
    const result = await runtime.enrollGitHub({
      onDeviceCode: async ({ userCode, verificationUri, expiresIn }) => {
        stdout.write("\nGitHub device authorization\n");
        stdout.write(`Open: ${verificationUri}\n`);
        stdout.write(`Enter code: ${userCode}\n`);
        stdout.write(`Code expires in ${Math.ceil(expiresIn / 60)} minutes.\n\n`);
      },
    });
    config.github.allowedActorIds = [...new Set([...config.github.allowedActorIds, result.actor.id])];
    config.github.repositories = serializeRepositoryInventory(result.repositories);
    await saveBridgeConfig(CONFIG_PATH, config);
    stdout.write(`GitHub authorized as @${result.actor.login}; actor ID added to local allowlist.\n`);
    stdout.write(`Discovered ${result.repositories.length} authorized repositories across ${result.installations.length} installation(s):\n`);
    for (const repository of result.repositories) {
      stdout.write(`  ${repository.fullName} (#${repository.id})${repository.ownerType ? ` [${repository.ownerType}]` : ""}\n`);
    }
    stdout.write("Tokens are encrypted locally. No task polling has been started.\n");
  } finally {
    await runtime.close();
  }
}

async function commandRediscover() {
  const config = await loadBridgeConfig(CONFIG_PATH);
  if (!config.github.clientId) throw new Error("github_app_client_id_not_configured");
  // The only input is the existing bridge passphrase, entered hidden in
  // Termux. Saved encrypted credentials are reused as-is: no Device Flow,
  // no Client ID / workspace / server password prompts.
  const passphrase = await secret("Enter your existing bridge passphrase (input hidden): ");
  const runtime = await BridgeRuntime.open({
    config, passphrase, paths: PATHS,
    passwordProvider: async () => process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "",
  });
  try {
    const result = await runtime.rediscoverGitHubRepositories();
    config.github.allowedActorIds = [...new Set([...config.github.allowedActorIds, result.actor.id])];
    config.github.repositories = serializeRepositoryInventory(result.repositories);
    await saveBridgeConfig(CONFIG_PATH, config);
    stdout.write(`GitHub enrollment recovered without Device Flow authorization as @${result.actor.login}; actor ID added to local allowlist.\n`);
    stdout.write(`Discovered ${result.repositories.length} authorized repositories across ${result.installations.length} installation(s):\n`);
    for (const repository of result.repositories) {
      stdout.write(`  ${repository.fullName} (#${repository.id})${repository.ownerType ? ` [${repository.ownerType}]` : ""}\n`);
    }
    stdout.write("Saved credentials were reused and remain encrypted locally. No task polling has been started.\n");
  } finally {
    await runtime.close();
  }
}

async function commandDiagnoseInstallations() {
  // Strictly read-only: the saved credentials are loaded (never refreshed,
  // never rewritten), no config or task store is touched, no Device Flow
  // endpoint is called, and the token is never printed. The only prompt
  // is the existing bridge passphrase, hidden, in Termux.
  const passphrase = await secret("Enter your existing bridge passphrase (input hidden): ");
  const credentials = await new EncryptedCredentialStore(PATHS.credentialFile).load(passphrase);
  const report = await diagnoseGitHubInstallations({
    accessToken: credentials.accessToken,
    accessTokenExpiresAt: credentials.accessTokenExpiresAt,
    refreshTokenExpiresAt: credentials.refreshTokenExpiresAt,
  });
  stdout.write(JSON.stringify(report, null, 2) + "\n");
}

async function commandConnect() {
  if (!(await fileExists(CONFIG_PATH))) await commandInit();
  const password = await commandConfigure();
  const config = await loadBridgeConfig(CONFIG_PATH);
  let passphrase;
  if (await fileExists(PATHS.taskFile)) {
    passphrase = await secret("Enter your existing bridge passphrase (input hidden): ");
  } else {
    passphrase = await secret("Choose a bridge passphrase (12+ bytes; input hidden): ");
    const confirm = await secret("Re-enter bridge passphrase: ");
    if (passphrase !== confirm) throw new Error("passphrases_do_not_match");
  }

  const runtime = await BridgeRuntime.open({
    config,
    passphrase,
    paths: PATHS,
    passwordProvider: async () => password,
    onError: async (event) => stderr.write(`Poll warning: ${event.code}; retry in ${Math.ceil(event.retryInMs / 1000)}s\n`),
    onCycle: async (event) => {
      if (event.received > 0) stdout.write(`Received ${event.received} valid task item(s).\n`);
      if (event.rejected > 0) stdout.write(`Rejected ${event.rejected} invalid or unauthorized task item(s).\n`);
      if (event.queued > 0) stdout.write(`Queued ${event.queued} plan prompt(s) in OpenCode; the agent was not started.\n`);
      if (event.skipped > 0) stdout.write(`Skipped ${event.skipped} task item(s) pending a supported action or successful handoff.\n`);
    },
  });
  try {
    const enrollment = await runtime.enrollGitHub({
      onDeviceCode: async ({ userCode, verificationUri, expiresIn }) => {
        stdout.write("\nGitHub device authorization\n");
        stdout.write(`Open: ${verificationUri}\n`);
        stdout.write(`Enter code: ${userCode}\n`);
        stdout.write(`Code expires in ${Math.ceil(expiresIn / 60)} minutes.\n\n`);
      },
    });
    config.github.allowedActorIds = [...new Set([...config.github.allowedActorIds, enrollment.actor.id])];
    config.github.repositories = serializeRepositoryInventory(enrollment.repositories);
    await saveBridgeConfig(CONFIG_PATH, config);
    stdout.write(`Verified GitHub @${enrollment.actor.login} and ${enrollment.repositories.length} authorized repositories across ${enrollment.installations.length} installation(s).\n`);
    for (const repository of enrollment.repositories) {
      stdout.write(`  ${repository.fullName} (#${repository.id})${repository.ownerType ? ` [${repository.ownerType}]` : ""}\n`);
    }

    const labelStatus = await runtime.ensureTaskLabel();
    if (!labelStatus.exists) {
      const createLabel = await line("The auxqent-task label is missing. Type CREATE TASK LABEL to create it in the repository, or press Enter to stop setup: ");
      if (createLabel !== "CREATE TASK LABEL") {
        stdout.write("Bridge setup paused. No task polling or queueing was enabled.\n");
        return;
      }
      const createdLabel = await runtime.ensureTaskLabel({ approved: true });
      stdout.write(`Created task inbox label: ${createdLabel.label}\n`);
    } else {
      stdout.write("Verified task inbox label: auxqent-task.\n");
    }

    const publish = await line("Type PUBLISH KEY to publish only the encryption public key in a public GitHub issue, or press Enter to copy it manually: ");
    if (publish === "PUBLISH KEY") {
      const published = await runtime.publishTaskEncryptionKey({ approved: true });
      stdout.write(`Public encryption key published: ${published.url}\n`);
    } else {
      const publicKey = runtime.getTaskEncryptionPublicKey();
      stdout.write(`Task encryption key fingerprint: ${publicKey.fingerprint}\n`);
      stdout.write("Copy this public key to ChatGPT for encrypting future task payloads:\n");
      stdout.write(publicKey.publicKey + "\n");
    }

    const enable = await line("Type ENABLE CONNECT to start polling and queue-only handoff, or press Enter to finish setup: ");
    if (enable !== "ENABLE CONNECT") {
      stdout.write("Connection authorized. Polling and queueing remain disabled.\n");
      return;
    }
    config.policy.allowTaskPolling = true;
    config.policy.allowQueueing = true;
    await saveBridgeConfig(CONFIG_PATH, config);
    runtime.config = config;
    runtime.openCodeClient.allowQueueing = true;
    stdout.write("Polling and queue-only handoff enabled. Agent execution remains disabled.\n");
    stdout.write("Keep Termux running; switch to OpenCode App to review queued tasks. Press Ctrl+C here to stop polling.\n");
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      await runtime.startPolling({ signal: controller.signal });
    } finally {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
    }
  } finally {
    await runtime.close();
  }
}

async function commandClearAuth() {
  const confirm = await line("This clears only local encrypted GitHub credentials. Type CLEAR: ");
  if (confirm !== "CLEAR") {
    stdout.write("Cancelled.\n");
    return;
  }
  const store = new EncryptedCredentialStore(PATHS.credentialFile);
  await store.clear();
  stdout.write("Local credentials cleared. Revoke the GitHub App authorization separately in GitHub Settings.\n");
}

async function commandEnable(kind, enabled) {
  const config = await loadBridgeConfig(CONFIG_PATH);
  if (kind === "polling" && enabled && (!config.github.clientId || config.github.allowedActorIds.length === 0)) {
    throw new Error("github_app_and_actor_allowlist_required");
  }
  if (kind === "polling" && enabled && repositoryInventoryFromConfig(config.github).length === 0) {
    throw new Error("github_repository_inventory_required");
  }
  if (kind === "queueing" && enabled && !config.opencode.workspaceDirectory) {
    throw new Error("opencode_workspace_required");
  }
  if (kind === "queueing" && enabled && !workspaceRepositoryFromConfig(config)) {
    throw new Error("workspace_repository_required");
  }
  const phrase = enabled ? (kind === "polling" ? "ENABLE POLLING" : "ENABLE QUEUEING") :
    (kind === "polling" ? "DISABLE POLLING" : "DISABLE QUEUEING");
  const confirm = await line(`Type ${phrase} to confirm: `);
  if (confirm !== phrase) {
    stdout.write("Cancelled.\n");
    return;
  }
  config.policy[kind === "polling" ? "allowTaskPolling" : "allowQueueing"] = enabled;
  await saveBridgeConfig(CONFIG_PATH, config);
  stdout.write(`${kind} ${enabled ? "enabled" : "disabled"}. Agent execution remains disabled.\n`);
}

async function commandPoll() {
  const config = await loadBridgeConfig(CONFIG_PATH);
  const runtime = await openRuntime(config);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  stdout.write("Bridge polling started in the foreground. Keep Termux running. Press Ctrl+C to stop.\n");
  try {
    await runtime.startPolling({ signal: controller.signal });
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await runtime.close();
  }
}

async function commandQueue(taskId) {
  const config = await loadBridgeConfig(CONFIG_PATH);
  const runtime = await openRuntime(config);
  try {
    const pending = runtime.listPendingTasks();
    const task = pending.find((item) => item.id === taskId);
    if (!task) throw new Error("task_not_pending_or_expired");
    stdout.write(`Task: ${task.id}\nAction: ${task.action}\nRepository: ${task.repository}\n`);
    stdout.write("This adds a prompt to an OpenCode session inbox; it does not start the agent.\n");
    const confirm = await line("Type QUEUE to approve this task handoff: ");
    if (confirm !== "QUEUE") {
      stdout.write("Cancelled.\n");
      return;
    }
    const result = await runtime.queueTask(taskId, { approved: true });
    stdout.write(`Queued in OpenCode session ${result.sessionId}. Agent started: no.\n`);
  } finally {
    await runtime.close();
  }
}

async function commandCancel(taskId) {
  const config = await loadBridgeConfig(CONFIG_PATH);
  const runtime = await openRuntime(config);
  try {
    const confirm = await line("Type CANCEL to remove the pending OpenCode inbox item: ");
    if (confirm !== "CANCEL") {
      stdout.write("Cancelled.\n");
      return;
    }
    const result = await runtime.cancelQueuedTask(taskId);
    stdout.write(`Task ${result.taskId} marked cancelled.\n`);
  } finally {
    await runtime.close();
  }
}

function help() {
  stdout.write([
    "AûXQént Termux Bridge",
    "  init                         create default private config",
    "  configure                    discover/confirm OpenCode V2 workspace (explicit clone path allowed)",
    "  connect                      guided one-time GitHub + OpenCode connection, then foreground polling",
    "  status                       show local bridge status",
    "  doctor                       read-only OpenCode server diagnostic",
    "  auth enroll                  authorize GitHub App Device Flow",
    "  auth rediscover              reuse saved credentials and rediscover repositories (no Device Flow)",
    "  auth diagnose                read-only: identity + installation visibility via saved credentials",
    "  auth clear                   clear local encrypted GitHub credentials",
    "  reset-state                  delete encrypted state after exact confirmation (config preserved)",
    "  enable-polling                explicitly enable GitHub task polling",
    "  disable-polling               disable GitHub task polling",
    "  enable-queueing               explicitly enable queue-only OpenCode handoff",
    "  disable-queueing              disable OpenCode queueing",
    "  poll                         run task polling in foreground",
    "  queue <task-id>              approve and queue a pending task",
    "  cancel <task-id>             cancel a queued inbox item",
    "  help                         show this help",
    "",
    "Execution and MCP activation are not implemented and remain disabled.",
  ].join("\n") + "\n");
}

async function main() {
  const [command, arg1, arg2] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") return help();
  if (command === "init") return commandInit();
  if (command === "reset-state") return commandResetState();
  if (command === "configure") return commandConfigure();
  if (command === "connect") return commandConnect();
  if (command === "status") return commandStatus();
  if (command === "doctor") {
    const config = await loadConfigOrDefault();
    const password = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || "";
    const result = await inspectOpenCode({ baseUrl: config.opencode.baseUrl, username: "opencode", password });
    stdout.write(JSON.stringify(result, null, 2) + "\n");
    if (!result.reachable || result.status !== "healthy" || result.versionFamily !== "v2") process.exitCode = 1;
    return;
  }
  if (command === "auth" && arg1 === "enroll") return commandEnroll();
  if (command === "auth" && arg1 === "rediscover") return commandRediscover();
  if (command === "auth" && arg1 === "diagnose") return commandDiagnoseInstallations();
  if (command === "auth" && arg1 === "clear") return commandClearAuth();
  if (command === "enable-polling") return commandEnable("polling", true);
  if (command === "disable-polling") return commandEnable("polling", false);
  if (command === "enable-queueing") return commandEnable("queueing", true);
  if (command === "disable-queueing") return commandEnable("queueing", false);
  if (command === "poll") return commandPoll();
  if (command === "queue" && arg1) return commandQueue(arg1);
  if (command === "cancel" && arg1) return commandCancel(arg1);
  throw new Error("unknown_command:" + command + (arg2 ? ":" + arg2 : ""));
}

main().catch((error) => {
  stderr.write("Bridge error: " + (typeof error?.message === "string" ? error.message : "unknown_error") + "\n");
  process.exitCode = 1;
});
