// Optional git auto-commit/push for the coordinator repository.
//
// The encrypted content store is the source for everything (including secrets);
// git is for code/history and must not become a secret leak. We stage only
// non-denied changed paths and skip the commit if everything is denied.

import { spawnSync } from "node:child_process";

export class GitSyncError extends Error {
  constructor(message, { step = null, stderr = null } = {}) {
    super(message);
    this.name = "GitSyncError";
    this.step = step;
    this.stderr = stderr;
  }
}

const DENY = [
  /(^|\/)\.env($|\.)/,
  /\.(pem|key|p12|pfx|keystore)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa)(\.|$)/,
  /(^|\/)credentials(\.|$)/i,
  /(^|\/)secrets?(\.|$)/i,
  /(^|\/)rclone\.conf$/i,
  /\.wrangler\/state(\/|$)/,
];

function git(repo, args, { timeout = 120000 } = {}) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw new GitSyncError(`git did not run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new GitSyncError(`git ${args.join(" ")} exited ${result.status}`, {
      stderr: (result.stderr ?? "").trim().slice(0, 4000) || null,
    });
  }
  return result.stdout ?? "";
}

function isDenied(path) {
  return DENY.some((re) => re.test(path));
}

function parseStatus(output) {
  // git status --porcelain -z: entries are NUL-separated; renames/copies are
  // followed by a second NUL-separated path (the new path).
  const tokens = output.split("\0").filter(Boolean);
  const paths = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (entry.length < 3) continue;
    const xy = entry.slice(0, 2);
    let path = entry.slice(3);
    if (xy[0] === "R" || xy[0] === "C") {
      // Next token is the original path; the current entry already holds the new path.
      i += 1;
    }
    paths.push(path);
  }
  return paths;
}

export function gitInfo(repo) {
  try {
    const commit = git(repo, ["rev-parse", "HEAD"]).trim();
    const branch = git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    return { commit, branch };
  } catch {
    return null;
  }
}

export function gitSync(repo, { remote = "origin", message = "content sync", timeout = 120000 } = {}) {
  try {
    git(repo, ["rev-parse", "--is-inside-work-tree"]);
  } catch (e) {
    return { ok: false, step: "repo", error: e.message };
  }

  try {
    git(repo, ["pull", "--rebase", "--autostash"], { timeout });
  } catch (e) {
    return { ok: false, step: "pull", error: e.message, stderr: e.stderr };
  }

  const status = spawnSync("git", ["-C", repo, "status", "--porcelain", "-z"], {
    encoding: "utf8",
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (status.error || status.status !== 0) {
    return { ok: false, step: "status", error: status.error?.message ?? "git status failed" };
  }
  const paths = parseStatus(status.stdout ?? "").filter((p) => p && !isDenied(p));
  if (paths.length === 0) {
    return { ok: true, changed: false, denied: true };
  }

  try {
    git(repo, ["add", "--", ...paths], { timeout });
    const staged = spawnSync("git", ["-C", repo, "diff", "--cached", "--quiet"], { timeout });
    if (staged.status === 0) {
      return { ok: true, changed: false };
    }
    if (staged.status !== 1) {
      return { ok: false, step: "staged", error: "git diff --cached failed" };
    }
    git(repo, ["commit", "-m", message], { timeout });
    git(repo, ["push", remote, "HEAD"], { timeout });
    return { ok: true, changed: true, commit: git(repo, ["rev-parse", "HEAD"]).trim() };
  } catch (e) {
    return { ok: false, step: "commit/push", error: e.message, stderr: e.stderr };
  }
}