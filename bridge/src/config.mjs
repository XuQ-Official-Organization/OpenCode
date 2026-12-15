import { mkdir, open, readFile, lstat, rename, chmod } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { isAbsolute } from "node:path";
import { validateBaseUrl } from "./doctor.mjs";
import {
  MAX_INVENTORY_ENTRIES,
  REPOSITORY_FULL_NAME_RE,
  normalizeRepositoryInventory,
} from "./repository-inventory.mjs";

export const DEFAULT_CONFIG = Object.freeze({
  schema: "auxqent.bridge.config.v1",
  github: {
    clientId: "",
    // Legacy single-repository seed (pre-multi-repository configs). Kept so
    // existing configs remain valid; superseded by the discovered
    // `repositories` inventory after enrollment. May be omitted entirely.
    repository: "XuQ-Official-Organization/OpenCode",
    repositoryId: 1496304845,
    // Discovered inventory of every repository accessible through the
    // authorized GitHub App installations: [{ id, fullName, ownerType? }].
    repositories: [],
    allowedActorIds: [],
  },
  opencode: {
    baseUrl: "http://127.0.0.1:4096",
    workspaceDirectory: "",
    // GitHub repository the workspace directory is verified/bound to.
    workspaceRepository: "",
  },
  policy: {
    allowTaskPolling: false,
    allowQueueing: false,
    allowExecution: false,
  },
  polling: {
    intervalMs: 30_000,
    maxBackoffMs: 900_000,
  },
});

export function validateBridgeConfig(config) {
  if (!config || typeof config !== "object" || config.schema !== DEFAULT_CONFIG.schema) {
    return { ok: false, reason: "config_schema_invalid" };
  }
  const github = config.github;
  if (!github || typeof github.clientId !== "string" ||
      (github.clientId !== "" && !/^[A-Za-z0-9_.-]{10,120}$/.test(github.clientId)) ||
      !Array.isArray(github.allowedActorIds) ||
      github.allowedActorIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    return { ok: false, reason: "github_config_invalid" };
  }
  // Legacy seed pair: both-or-neither, each well-formed when present. Its
  // correspondence to a real repository is established at enrollment time
  // against the discovered inventory, not by hardcoding one repository here.
  const hasLegacyRepository = github.repository !== undefined && github.repository !== null && github.repository !== "";
  const hasLegacyRepositoryId = github.repositoryId !== undefined && github.repositoryId !== null && github.repositoryId !== "";
  if (hasLegacyRepository !== hasLegacyRepositoryId ||
      (hasLegacyRepository &&
        (typeof github.repository !== "string" || !REPOSITORY_FULL_NAME_RE.test(github.repository) ||
         !Number.isSafeInteger(github.repositoryId) || github.repositoryId <= 0))) {
    return { ok: false, reason: "github_config_invalid" };
  }
  if (github.repositories !== undefined) {
    if (!Array.isArray(github.repositories) || github.repositories.length > MAX_INVENTORY_ENTRIES) {
      return { ok: false, reason: "github_config_invalid" };
    }
    try {
      normalizeRepositoryInventory(github.repositories);
    } catch {
      return { ok: false, reason: "github_config_invalid" };
    }
  }
  const opencode = config.opencode;
  if (!opencode || typeof opencode.baseUrl !== "string" ||
      !validateBaseUrl(opencode.baseUrl).ok ||
      typeof opencode.workspaceDirectory !== "string" ||
      (opencode.workspaceDirectory !== "" && !isAbsolute(opencode.workspaceDirectory)) ||
      (opencode.workspaceRepository !== undefined && typeof opencode.workspaceRepository !== "string") ||
      (typeof opencode.workspaceRepository === "string" && opencode.workspaceRepository !== "" &&
       !REPOSITORY_FULL_NAME_RE.test(opencode.workspaceRepository))) {
    return { ok: false, reason: "opencode_config_invalid" };
  }
  const policy = config.policy;
  if (!policy || typeof policy.allowTaskPolling !== "boolean" ||
      typeof policy.allowQueueing !== "boolean" || typeof policy.allowExecution !== "boolean" ||
      policy.allowExecution !== false) {
    return { ok: false, reason: "policy_config_invalid" };
  }
  const polling = config.polling;
  if (!polling || !Number.isSafeInteger(polling.intervalMs) || polling.intervalMs < 1000 ||
      !Number.isSafeInteger(polling.maxBackoffMs) || polling.maxBackoffMs < polling.intervalMs ||
      polling.maxBackoffMs > 3_600_000) {
    return { ok: false, reason: "polling_config_invalid" };
  }
  return { ok: true };
}

export function defaultConfigPath(homeDirectory) {
  if (typeof homeDirectory !== "string" || !isAbsolute(homeDirectory)) {
    throw new Error("config_home_directory_invalid");
  }
  return resolve(homeDirectory, ".config", "auxqent-bridge", "config.json");
}

export async function loadBridgeConfig(filePath) {
  const target = resolve(filePath);
  let parsed;
  try {
    const info = await lstat(target);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024) {
      throw new Error("bridge_config_file_unsafe");
    }
    parsed = JSON.parse(await readFile(target, "utf8"));
  } catch (error) {
    if (error?.message === "bridge_config_file_unsafe") throw error;
    throw new Error("bridge_config_missing_or_invalid");
  }
  const validation = validateBridgeConfig(parsed);
  if (!validation.ok) throw new Error(validation.reason);
  return parsed;
}

export async function saveBridgeConfig(filePath, config) {
  const validation = validateBridgeConfig(config);
  if (!validation.ok) throw new Error(validation.reason);
  const target = resolve(filePath);
  const directory = dirname(target);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const directoryInfo = await lstat(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    throw new Error("bridge_config_directory_unsafe");
  }
  await chmod(directory, 0o700);
  try {
    const info = await lstat(target);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("bridge_config_file_unsafe");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const temporary = `${target}.${process.pid}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(config, null, 2) + "\n", "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, target);
  await chmod(target, 0o600);
  const directoryHandle = await open(directory, "r");
  try {
    await directoryHandle.sync();
  } finally {
    await directoryHandle.close();
  }
  return target;
}
