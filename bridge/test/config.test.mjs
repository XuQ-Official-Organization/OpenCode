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

test("refuses remote HTTPS OpenCode endpoints to keep the bridge same-device only", () => {
  const remote = structuredClone(DEFAULT_CONFIG);
  remote.opencode.baseUrl = "https://bridge.example.com";
  assert.equal(validateBridgeConfig(remote).reason, "opencode_config_invalid");
});
