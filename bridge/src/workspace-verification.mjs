import { execFile as nodeExecFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute } from "node:path";
import { stat } from "node:fs/promises";

const execFile = promisify(nodeExecFile);

function normalizeGitHubRemote(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  const remote = value.trim();
  let owner;
  let name;

  const scp = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(remote);
  if (scp) {
    [, owner, name] = scp;
  } else {
    let url;
    try { url = new URL(remote); } catch { return null; }
    if (!["https:", "ssh:"].includes(url.protocol) ||
        url.hostname.toLowerCase() !== "github.com" ||
        url.port || url.search || url.hash ||
        (url.protocol === "https:" && (url.username || url.password)) ||
        (url.protocol === "ssh:" && url.username && url.username.toLowerCase() !== "git")) {
      return null;
    }
    const match = /^\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.pathname);
    if (!match) return null;
    [, owner, name] = match;
  }

  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(name)) return null;
  return owner.toLowerCase() + "/" + name.toLowerCase();
}

/**
 * Read the actual GitHub `owner/repo` origin of a workspace directory
 * without comparing it to an expected value. Throws the same
 * `workspace_*` codes as verifyWorkspaceRepository. Used by guided setup
 * to bind a workspace to whichever authorized repository it really is.
 */
export async function getWorkspaceRepositoryOrigin(directory, {
  execFileImpl = execFile,
} = {}) {
  if (typeof directory !== "string" || !isAbsolute(directory)) {
    throw new Error("workspace_directory_must_be_absolute");
  }
  let info;
  try { info = await stat(directory); }
  catch { throw new Error("workspace_directory_unavailable"); }
  if (!info.isDirectory()) throw new Error("workspace_path_not_directory");

  let result;
  try {
    result = await execFileImpl("git", ["-C", directory, "remote", "get-url", "origin"], {
      timeout: 5000,
      maxBuffer: 4096,
      encoding: "utf8",
      windowsHide: true,
    });
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error("workspace_git_not_installed");
    if (error?.code === "ETIMEDOUT") throw new Error("workspace_git_remote_check_timeout");
    throw new Error("workspace_origin_remote_unavailable");
  }

  const lines = String(result?.stdout ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length !== 1) throw new Error("workspace_origin_ambiguous");
  const actual = normalizeGitHubRemote(lines[0]);
  if (!actual) throw new Error("workspace_origin_not_github");
  return actual;
}

export async function verifyWorkspaceRepository(directory, expectedRepository, {
  execFileImpl = execFile,
} = {}) {
  if (typeof directory !== "string" || !isAbsolute(directory)) {
    throw new Error("workspace_directory_must_be_absolute");
  }
  if (typeof expectedRepository !== "string" ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(expectedRepository)) {
    throw new Error("workspace_expected_repository_invalid");
  }

  let info;
  try { info = await stat(directory); }
  catch { throw new Error("workspace_directory_unavailable"); }
  if (!info.isDirectory()) throw new Error("workspace_path_not_directory");

  let result;
  try {
    result = await execFileImpl("git", ["-C", directory, "remote", "get-url", "origin"], {
      timeout: 5000,
      maxBuffer: 4096,
      encoding: "utf8",
      windowsHide: true,
    });
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error("workspace_git_not_installed");
    if (error?.code === "ETIMEDOUT") throw new Error("workspace_git_remote_check_timeout");
    throw new Error("workspace_origin_remote_unavailable");
  }

  const lines = String(result?.stdout ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length !== 1) throw new Error("workspace_origin_ambiguous");
  const actual = normalizeGitHubRemote(lines[0]);
  const expected = expectedRepository.toLowerCase();
  if (!actual) throw new Error("workspace_origin_not_github");
  if (actual !== expected) throw new Error("workspace_origin_repository_mismatch");
  return { verified: true, repository: expectedRepository };
}
