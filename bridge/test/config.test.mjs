import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, defaultConfigPath, loadBridgeConfig, saveBridgeConfig, validateBridgeConfig } from "../src/config.mjs";

test("ships with all network and execution capabilities disabled", () => {
  assert.equal(validateBridgeConfig(DEFAULT_CONFIG).ok, true);
  assert.equal(DEFAULT_CONFIG.policy.allowTaskPolling, false);
  assert.equal(DEFAULT_CONFIG.policy.allowQueueing, false);
  assert.equal(DEFAULT_CONFIG.policy.allowExecution, false);
});

test("rejects unsafe server endpoints and relative workspaces", () => {
  const unsafe = structuredClone(DEFAULT_CONFIG);
  unsafe.opencode.baseUrl = "http://192.168.1.10:4096";
  assert.equal(validateBridgeConfig(unsafe).reason, "opencode_config_invalid");
  const relative = structuredClone(DEFAULT_CONFIG);
  relative.opencode.workspaceDirectory = "../repo";
  assert.equal(validateBridgeConfig(relative).reason, "opencode_config_invalid");
});

test("never allows execution policy to be enabled through config", () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.policy.allowExecution = true;
  assert.equal(validateBridgeConfig(config).reason, "policy_config_invalid");
});

test("persists config with owner-only permissions and reloads it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-config-"));
  try {
    const path = join(directory, "private", "config.json");
    await saveBridgeConfig(path, structuredClone(DEFAULT_CONFIG));
    const loaded = await loadBridgeConfig(path);
    const info = await stat(path);
    const parent = await stat(join(directory, "private"));
    assert.equal(loaded.github.repository, DEFAULT_CONFIG.github.repository);
    assert.equal(info.mode & 0o077, 0);
    assert.equal(parent.mode & 0o077, 0);
    assert.equal((await readFile(path, "utf8")).includes('"allowExecution": true'), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("uses the private config directory under the supplied home", () => {
  assert.equal(
    defaultConfigPath("/data/data/com.termux/files/home"),
    "/data/data/com.termux/files/home/.config/auxqent-bridge/config.json",
  );
});

test("rejects malformed config files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-config-"));
  try {
    const path = join(directory, "config.json");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path, "{bad json");
    await assert.rejects(() => loadBridgeConfig(path), /bridge_config_missing_or_invalid/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects symlinked configuration files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-config-link-"));
  try {
    const real = join(directory, "real.json");
    const link = join(directory, "config.json");
    await writeFile(real, JSON.stringify(DEFAULT_CONFIG));
    await symlink(real, link);
    await assert.rejects(() => loadBridgeConfig(link), /bridge_config_file_unsafe/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("accepts a multi-repository inventory and any well-formed legacy seed", () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.github.repositories = [
    { id: 1496304845, fullName: "XuQ-Official-Organization/OpenCode", ownerType: "Organization" },
    { id: 333, fullName: "elianssotero/scripts", ownerType: "User" },
    { id: 222, fullName: "Acme-Org/widgets", ownerType: "Organization" },
  ];
  config.opencode.workspaceRepository = "elianssotero/scripts";
  assert.equal(validateBridgeConfig(config).ok, true);

  // Pre-multi-repository configs (no inventory/workspaceRepository fields)
  // must remain valid without migration.
  const legacy = structuredClone(DEFAULT_CONFIG);
  delete legacy.github.repositories;
  delete legacy.opencode.workspaceRepository;
  assert.equal(validateBridgeConfig(legacy).ok, true);

  // A different well-formed legacy seed is no longer hard-rejected.
  const reseeded = structuredClone(DEFAULT_CONFIG);
  reseeded.github.repository = "elianssotero/scripts";
  reseeded.github.repositoryId = 333;
  assert.equal(validateBridgeConfig(reseeded).ok, true);
});

test("rejects malformed or conflicting repository inventories", () => {
  for (const repositories of [
    [{ id: 1496304845, fullName: "XuQ-Official-Organization/OpenCode" }, { id: 1496304845, fullName: "Other/Thing" }],
    [{ id: 0, fullName: "a/b" }],
    [{ id: 1, fullName: "missing-slash" }],
    [{ id: 1, fullName: "a/b", ownerType: "Company" }],
    "not-an-array",
  ]) {
    const config = structuredClone(DEFAULT_CONFIG);
    config.github.repositories = repositories;
    assert.equal(validateBridgeConfig(config).reason, "github_config_invalid");
  }
  const noSeedId = structuredClone(DEFAULT_CONFIG);
  delete noSeedId.github.repositoryId;
  assert.equal(validateBridgeConfig(noSeedId).reason, "github_config_invalid");
  const badWorkspaceRepo = structuredClone(DEFAULT_CONFIG);
  badWorkspaceRepo.opencode.workspaceRepository = "not a repo";
  assert.equal(validateBridgeConfig(badWorkspaceRepo).reason, "opencode_config_invalid");
});

test("refuses remote HTTPS OpenCode endpoints to keep the bridge same-device only", () => {
  const remote = structuredClone(DEFAULT_CONFIG);
  remote.opencode.baseUrl = "https://bridge.example.com";
  assert.equal(validateBridgeConfig(remote).reason, "opencode_config_invalid");
});
