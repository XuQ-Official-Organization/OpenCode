import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BridgeRuntime, defaultBridgePaths } from "../src/runtime.mjs";
import { DEFAULT_CONFIG } from "../src/config.mjs";

const passphrase = "runtime-bridge-test-passphrase";
const workspace = "/data/data/com.termux/files/home/OpenCode";
const task = {
  id: "task_1234567890",
  action: "task.plan",
  repository: "XuQ-Official-Organization/OpenCode",
  issuedAt: 1_800_000_000_000,
  expiresAt: 1_800_000_060_000,
  payload: { prompt: "Prepare a plan only", title: "Runtime test" },
};

async function withRuntime(config, fetchImpl, run, workspaceVerifier = async (_directory, repository) => ({ verified: true, repository })) {
  const home = await mkdtemp(join(tmpdir(), "auxqent-runtime-"));
  const paths = {
    credentialFile: join(home, "state", "credentials.enc"),
    taskFile: join(home, "state", "tasks.enc"),
    replayDirectory: join(home, "state", "replay"),
  };
  let runtime;
  try {
    runtime = await BridgeRuntime.open({
      config, passphrase, paths, fetchImpl,
      passwordProvider: async () => "",
      workspaceVerifier,
      nowImpl: () => 1_800_000_000_010,
      sleepImpl: async () => {},
    });
    await run(runtime);
  } finally {
    if (runtime) await runtime.close();
    await rm(home, { recursive: true, force: true });
  }
}

test("uses private Termux state paths", () => {
  const paths = defaultBridgePaths("/data/data/com.termux/files/home");
  assert.equal(paths.taskFile, "/data/data/com.termux/files/home/.local/state/auxqent-bridge/tasks.enc");
});

test("keeps polling and queueing disabled by default", async () => {
  await withRuntime(structuredClone(DEFAULT_CONFIG), async () => { throw Error("must not call network"); }, async (runtime) => {
    assert.equal(runtime.status().taskPollingEnabled, false);
    assert.equal(runtime.status().taskQueueEnabled, false);
    await assert.rejects(() => runtime.startPolling(), /task_polling_capability_disabled/);
    await assert.rejects(() => runtime.queueTask(task.id, { approved: true }), /task_queue_capability_disabled/);
  });
});

test("queues a received task into OpenCode only after local policy and per-task approval", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  await withRuntime(config, async (url, options) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/info") return new Response(JSON.stringify({ version: "2.1.0" }));
    if (parsed.pathname === "/api/location") return new Response(JSON.stringify({ directory: workspace, project: {} }));
    if (parsed.pathname === "/api/session" && options.method === "POST") return new Response(JSON.stringify({ data: { id: "ses_1234567890abcdef" } }));
    if (parsed.pathname === "/api/session/ses_1234567890abcdef/inbox") return new Response(JSON.stringify({ data: [] }));
    if (parsed.pathname === "/api/session/ses_1234567890abcdef/prompt") return new Response(JSON.stringify({ data: { id: "msg_1234567890abcdef" } }));
    throw new Error("unexpected endpoint");
  }, async (runtime) => {
    const store = runtime.taskStore;
    await store.put(task, 1_800_000_000_001);
    await store.transition(task.id, "received", {}, 1_800_000_000_002);
    await assert.rejects(() => runtime.queueTask(task.id), /task_queue_approval_required/);
    const result = await runtime.queueTask(task.id, { approved: true });
    assert.equal(result.state, "queued");
    assert.equal(result.started, false);
    assert.equal(store.get(task.id).state, "queued");
  });
});

test("requires a GitHub actor allowlist before polling", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowTaskPolling = true;
  await withRuntime(config, async () => { throw Error("must not call network"); }, async (runtime) => {
    await assert.rejects(() => runtime.startPolling(), /github_actor_allowlist_empty/);
  });
});

test("closes stores and rejects later runtime operations", async () => {
  const home = await mkdtemp(join(tmpdir(), "auxqent-runtime-"));
  const paths = {
    credentialFile: join(home, "state", "credentials.enc"),
    taskFile: join(home, "state", "tasks.enc"),
    replayDirectory: join(home, "state", "replay"),
  };
  const runtime = await BridgeRuntime.open({
    config: structuredClone(DEFAULT_CONFIG), passphrase, paths,
    fetchImpl: async () => { throw Error("no network"); },
  });
  await runtime.close();
  assert.equal(runtime.taskKeypair, null);
  assert.equal(runtime.passphrase, null);
  assert.throws(() => runtime.status(), /bridge_runtime_closed/);
  await rm(home, { recursive: true, force: true });
});

test("automatically hands off plan tasks only after global queue consent", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  await withRuntime(config, async (url, options) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/info") return new Response(JSON.stringify({ version: "2.1.0" }));
    if (parsed.pathname === "/api/location") return new Response(JSON.stringify({ directory: workspace, project: {} }));
    if (parsed.pathname === "/api/session" && options.method === "POST") return new Response(JSON.stringify({ data: { id: "ses_1234567890abcdef" } }));
    if (parsed.pathname === "/api/session/ses_1234567890abcdef/inbox") return new Response(JSON.stringify({ data: [] }));
    if (parsed.pathname === "/api/session/ses_1234567890abcdef/prompt") return new Response(JSON.stringify({ data: { id: "msg_1234567890abcdef" } }));
    throw new Error("unexpected endpoint");
  }, async (runtime) => {
    await runtime.taskStore.put(task, 1_800_000_000_001);
    await runtime.taskStore.transition(task.id, "received", {}, 1_800_000_000_002);
    const result = await runtime.queuePendingTasks();
    assert.deepEqual(result, { queued: 1, skipped: 0 });
    assert.equal(runtime.taskStore.get(task.id).state, "queued");
  });
});

test("does not auto-handoff non-plan actions", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  await withRuntime(config, async () => { throw new Error("must not call OpenCode"); }, async (runtime) => {
    const nonPlan = { ...task, id: "task_1234567891", action: "task.execute" };
    await runtime.taskStore.put(nonPlan, 1_800_000_000_001);
    await runtime.taskStore.transition(nonPlan.id, "received", {}, 1_800_000_000_002);
    assert.deepEqual(await runtime.queuePendingTasks(), { queued: 0, skipped: 1 });
    assert.equal(runtime.taskStore.get(nonPlan.id).state, "received");
  });
});

test("completes GitHub App device enrollment and verifies repository identity", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.github.clientId = "Iv1.1234567890abcdef";
  const home = await mkdtemp(join(tmpdir(), "auxqent-runtime-enroll-"));
  const paths = {
    credentialFile: join(home, "state", "credentials.enc"),
    taskFile: join(home, "state", "tasks.enc"),
    replayDirectory: join(home, "state", "replay"),
  };
  const runtime = await BridgeRuntime.open({
    config, passphrase, paths, nowImpl: () => 1_800_000_000_010, sleepImpl: async () => {},
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      if (parsed.hostname === "github.com" && parsed.pathname === "/login/device/code") {
        return new Response(JSON.stringify({
          device_code: "device-private",
          user_code: "ABCD-EFGH",
          verification_uri: "https://github.com/login/device",
          expires_in: 900,
          interval: 5,
        }));
      }
      if (parsed.hostname === "github.com" && parsed.pathname === "/login/oauth/access_token") {
        return new Response(JSON.stringify({
          access_token: "access-secret",
          refresh_token: "refresh-secret",
          expires_in: 28800,
          refresh_token_expires_in: 15897600,
          token_type: "bearer",
        }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/user") {
        return new Response(JSON.stringify({ id: 342948820, login: "bridge-owner" }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/user/installations") {
        return new Response(JSON.stringify({
          total_count: 1,
          installations: [{
            id: 777, app_id: 6218615,
            account: { login: "XuQ-Official-Organization", type: "Organization" },
            repository_selection: "selected",
          }],
        }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/user/installations/777/repositories") {
        return new Response(JSON.stringify({
          total_count: 1,
          repositories: [{
            id: config.github.repositoryId, full_name: config.github.repository,
            owner: { login: "XuQ-Official-Organization", type: "Organization" },
          }],
        }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/repos/" + config.github.repository) {
        return new Response(JSON.stringify({ id: config.github.repositoryId, full_name: config.github.repository, private: false }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/repos/" + config.github.repository + "/labels/auxqent-task") {
        return new Response(JSON.stringify({ name: "auxqent-task" }));
      }
      if (parsed.hostname === "api.github.com" && parsed.pathname === "/repos/" + config.github.repository + "/issues") {
        return new Response(JSON.stringify([]));
      }
      throw new Error("unexpected GitHub endpoint");
    },
  });
  try {
    let displayed;
    const result = await runtime.enrollGitHub({
      onDeviceCode: async (challenge) => { displayed = challenge; },
    });
    assert.equal(displayed.userCode, "ABCD-EFGH");
    assert.deepEqual(result.actor, { id: 342948820, login: "bridge-owner" });
    assert.equal(result.repository.id, config.github.repositoryId);
    assert.deepEqual(result.repositories, [{
      id: config.github.repositoryId,
      fullName: config.github.repository,
      ownerType: "Organization",
    }]);
    assert.equal(result.installations.length, 1);
    assert.equal(result.issuesReadAccessVerified, true);
    const encrypted = await (await import("node:fs/promises")).readFile(paths.credentialFile, "utf8");
    assert.equal(encrypted.includes("access-secret"), false);
    assert.equal(encrypted.includes("refresh-secret"), false);
  } finally {
    await runtime.close();
    await rm(home, { recursive: true, force: true });
  }
});

async function seedSavedCredentials(runtime) {
  const now = 1_800_000_000_010;
  await runtime.credentialStore.save({
    accessToken: "saved-access-secret",
    refreshToken: "saved-refresh-secret",
    accessTokenExpiresAt: now + 28_800_000,
    refreshTokenExpiresAt: now + 15_897_600_000,
    tokenType: "bearer",
  }, passphrase);
}

function mockGitHubFetch(config, calls, { installations = null, repositoriesByInstallation = {} } = {}) {
  return async (url) => {
    const parsed = new URL(url);
    calls.push(parsed.hostname + parsed.pathname);
    if (parsed.hostname === "github.com") {
      throw new Error("Device Flow endpoints must not be called during rediscovery");
    }
    if (parsed.pathname === "/user") {
      return new Response(JSON.stringify({ id: 342948820, login: "bridge-owner" }));
    }
    if (parsed.pathname === "/user/installations") {
      return new Response(JSON.stringify({
        total_count: 1,
        installations: installations ?? [{
          id: 777, app_id: 6218615,
          account: { login: "XuQ-Official-Organization", type: "Organization" },
          repository_selection: "selected",
        }],
      }));
    }
    if (parsed.pathname === "/user/installations/777/repositories") {
      return new Response(JSON.stringify({
        total_count: 1,
        repositories: repositoriesByInstallation[777] ?? [{
          id: config.github.repositoryId, full_name: config.github.repository,
          owner: { login: "XuQ-Official-Organization", type: "Organization" },
        }],
      }));
    }
    if (parsed.pathname === "/repos/" + config.github.repository) {
      return new Response(JSON.stringify({ id: config.github.repositoryId, full_name: config.github.repository, private: false }));
    }
    if (parsed.pathname === "/repos/" + config.github.repository + "/issues") {
      return new Response(JSON.stringify([]));
    }
    throw new Error("unexpected endpoint " + parsed.pathname);
  };
}

test("recovers enrollment from saved credentials without Device Flow", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.github.clientId = "Iv1.1234567890abcdef";
  const calls = [];
  await withRuntime(config, mockGitHubFetch(config, calls), async (runtime) => {
    // Simulate the exact interrupted sequence: credentials persisted by a
    // completed authorization, discovery never adopted.
    await seedSavedCredentials(runtime);
    const result = await runtime.rediscoverGitHubRepositories();
    assert.equal(result.recovered, true);
    assert.deepEqual(result.actor, { id: 342948820, login: "bridge-owner" });
    assert.deepEqual(result.repositories, [{
      id: config.github.repositoryId,
      fullName: config.github.repository,
      ownerType: "Organization",
    }]);
    assert.equal(result.installations.length, 1);
    assert.equal(result.issuesReadAccessVerified, true);
    assert.equal(calls.some((call) => call.includes("/login/")), false);
    assert.equal(runtime.status().authorizedRepositoryCount, 1);
    assert.equal(runtime.status().taskPollingEnabled, false);
    const encrypted = await (await import("node:fs/promises")).readFile(runtime.paths.credentialFile, "utf8");
    assert.equal(encrypted.includes("saved-access-secret"), false);
    assert.equal(encrypted.includes("saved-refresh-secret"), false);
  });
});

test("rediscovery without saved credentials fails closed before any network call", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.github.clientId = "Iv1.1234567890abcdef";
  const calls = [];
  await withRuntime(config, async (url) => {
    calls.push(String(url));
    throw new Error("network must not be called");
  }, async (runtime) => {
    await assert.rejects(() => runtime.rediscoverGitHubRepositories(), /github_credentials_not_saved/);
    assert.equal(calls.length, 0);
  });
});

test("rediscovery distinguishes no installations from installations without repositories", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.github.clientId = "Iv1.1234567890abcdef";

  const noInstallationCalls = [];
  await withRuntime(config, mockGitHubFetch(config, noInstallationCalls, { installations: [] }), async (runtime) => {
    await seedSavedCredentials(runtime);
    await assert.rejects(() => runtime.rediscoverGitHubRepositories(),
      /github_repository_discovery_no_installations/);
    assert.equal(noInstallationCalls.some((call) => call.includes("/login/")), false);
  });

  const noRepositoryCalls = [];
  await withRuntime(config, mockGitHubFetch(config, noRepositoryCalls, { repositoriesByInstallation: { 777: [] } }), async (runtime) => {
    await seedSavedCredentials(runtime);
    await assert.rejects(() => runtime.rediscoverGitHubRepositories(),
      /github_repository_discovery_no_repositories/);
    assert.equal(noRepositoryCalls.some((call) => call.includes("/login/")), false);
  });
});

test("publishes only the public task encryption key after explicit approval", async () => {
  await withRuntime(structuredClone(DEFAULT_CONFIG), async () => { throw new Error("network not expected"); }, async (runtime) => {
    let created;
    runtime.apiClient.createIssue = async (repository, title, body) => {
      created = { repository, title, body };
      return { number: 91, url: "https://github.com/XuQ-Official-Organization/OpenCode/issues/91" };
    };
    await assert.rejects(() => runtime.publishTaskEncryptionKey(), /public_key_publish_approval_required/);
    const result = await runtime.publishTaskEncryptionKey({ approved: true });
    assert.equal(result.number, 91);
    assert.equal(created.repository, DEFAULT_CONFIG.github.repository);
    assert.match(created.body, /BEGIN PUBLIC KEY/);
    assert.equal(created.body.includes("BEGIN PRIVATE KEY"), false);
    assert.equal(created.body.includes("PRIVATE KEY-----"), false);
  });
});

test("creates the task label only after explicit local approval", async () => {
  await withRuntime(structuredClone(DEFAULT_CONFIG), async () => { throw new Error("network not expected"); }, async (runtime) => {
    const missing = Object.assign(new Error("missing"), { code: "github_resource_not_found" });
    let createCount = 0;
    runtime.apiClient.getLabel = async () => { throw missing; };
    runtime.apiClient.createLabel = async (_repository, label) => {
      createCount += 1;
      return { name: label };
    };
    assert.deepEqual(await runtime.ensureTaskLabel(), {
      exists: false,
      requiresApproval: true,
      label: "auxqent-task",
    });
    assert.equal(createCount, 0);
    assert.deepEqual(await runtime.ensureTaskLabel({ approved: true }), {
      exists: true,
      created: true,
      label: "auxqent-task",
    });
    assert.equal(createCount, 1);
  });
});

test("refuses task handoff when the workspace origin no longer matches the configured repository", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  let networkCalls = 0;
  await withRuntime(config, async () => {
    networkCalls += 1;
    throw new Error("OpenCode API must not be called");
  }, async (runtime) => {
    await runtime.taskStore.put(task, 1_800_000_000_001);
    await runtime.taskStore.transition(task.id, "received", {}, 1_800_000_000_002);
    await assert.rejects(
      () => runtime.queueTask(task.id, { approved: true }),
      /workspace_origin_repository_mismatch/,
    );
    assert.equal(runtime.taskStore.get(task.id).state, "received");
    assert.equal(networkCalls, 0);
  }, async () => { throw new Error("workspace_origin_repository_mismatch"); });
});

test("refuses queueing for inventory repositories other than the workspace-bound repository", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  config.opencode.workspaceRepository = task.repository;
  config.github.repositories = [
    { id: config.github.repositoryId, fullName: task.repository, ownerType: "Organization" },
    { id: 333, fullName: "elianssotero/scripts", ownerType: "User" },
  ];
  await withRuntime(config, async () => { throw new Error("OpenCode API must not be called"); }, async (runtime) => {
    const otherRepoTask = { ...task, id: "task_otherrepo_01", repository: "elianssotero/scripts" };
    await runtime.taskStore.put(otherRepoTask, 1_800_000_000_001);
    await runtime.taskStore.transition(otherRepoTask.id, "received", {}, 1_800_000_000_002);
    await assert.rejects(
      () => runtime.queueTask(otherRepoTask.id, { approved: true }),
      /task_repository_workspace_mismatch/,
    );
    assert.equal(runtime.taskStore.get(otherRepoTask.id).state, "received");

    const unauthorizedTask = { ...task, id: "task_unknownrepo1", repository: "someone-else/private-thing" };
    await runtime.taskStore.put(unauthorizedTask, 1_800_000_000_001);
    await runtime.taskStore.transition(unauthorizedTask.id, "received", {}, 1_800_000_000_002);
    await assert.rejects(
      () => runtime.queueTask(unauthorizedTask.id, { approved: true }),
      /task_repository_not_authorized/,
    );
    assert.equal(runtime.taskStore.get(unauthorizedTask.id).state, "received");
    assert.equal(runtime.status().authorizedRepositoryCount, 2);
    assert.equal(runtime.status().workspaceRepository, task.repository);
  });
});

test("verifies the workspace before enabling polling with queueing consent", async () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowTaskPolling = true;
  config.policy.allowQueueing = true;
  config.opencode.workspaceDirectory = workspace;
  config.github.allowedActorIds = [123];
  let networkCalls = 0;
  await withRuntime(config, async () => {
    networkCalls += 1;
    throw new Error("GitHub API must not be called");
  }, async (runtime) => {
    await assert.rejects(() => runtime.startPolling(), /workspace_origin_repository_mismatch/);
    assert.equal(networkCalls, 0);
  }, async () => { throw new Error("workspace_origin_repository_mismatch"); });
});
