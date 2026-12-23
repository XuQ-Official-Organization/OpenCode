// Content-sync scope: app-scope defaults (all OpenCode app data/config/project
// files and the coordinator tree), excluding regenerable caches, binaries,
// logs, test/build artifacts, and unrelated Session 2/3 / XûQ trees.
//
// The sync is intentionally explicit about what is NOT included: a full
// 8.6G filesystem copy would waste free-tier storage and is not meaningful
// app content. The manifest records the exclude rules so bootstrap and verify
// know exactly what a bundle is supposed to contain.

export const CONTENT_SCHEMA = 1;
export const DEFAULT_CHUNK_SIZE = 4 * 1024 * 1024;

export function defaultRoots() {
  return [
    { name: "home", path: process.env.CONTENT_HOME_ROOT || "/data/home" },
    { name: "tmp", path: process.env.CONTENT_TMP_ROOT || "/data/tmp/opencode" },
  ];
}

// Patterns are relative to a root. `roots: ["home"]` / `["tmp"]` restricts a
// rule to that root; omitted roots means every root.
export const EXCLUDE_RULES = [
  {
    // Regenerable environment, caches, runtimes, browser profiles, VCS build
    // output, DB sidecars (VACUUM INTO replaces live .db files), temp/swap.
    patterns: [
      ".bun/**",
      "**/.bun/**",
      "**/.npm/**",
      "**/.cache/**",
      "**/.codex/**",
      "**/node_modules/**",
      "**/.runtime/**",
      "**/chromium/**",
      "**/node-compile-cache/**",
      "**/*.db-wal",
      "**/*.db-shm",
      "**/*.db-journal",
      "**/*.db-old-malformed",
      "**/*.old-malformed",
      "**/*.tmp",
      "**/*.swp",
      "**/*~",
      "**/*.core",
      "**/core",
      "**/*.log",
      "**/logs/**",
      "**/.DS_Store",
      "**/Thumbs.db",
      "**/site-packages/torch/**",
      "**/site-packages/torch*",
      "**/site-packages/**",
    ],
  },
  {
    roots: ["home"],
    patterns: [
      // Volatile/large OpenCode runtime data; the DB itself is snapshotted
      // consistently and the snapshot directory is part of the content.
      ".opencode/bin/**",
      ".local/share/opencode/log/**",
      ".local/share/opencode/shell/**",
      ".local/share/opencode/tool-output/**",
      ".local/share/opencode/backups/**",
      // Test/restore scratch and unrelated XûQ trees (Session 1 scope).
      "restore/**",
      "test-restore/**",
      "test-restore-full/**",
      "XuQ-Central-Command-Center/**",
    ],
  },
  {
    roots: ["tmp"],
    patterns: [
      // Large build/test/output artifacts, not app content.
      "phase4/**",
      "s2/**",
      "mw06-verify/**",
      "oc-app_bg.wasm",
      "strings.txt",
      "facade-backup-drill.sqlite",
    ],
  },
];

function globToRegExp(glob) {
  let re = "^";
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      // `**/` matches zero or more directory segments (so root-level paths
      // like `foo.db-old-malformed` are excluded too).
      if (glob[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") {
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  re += "/?$";
  return new RegExp(re);
}

function matchPattern(pattern, path, isDir) {
  const re = globToRegExp(pattern);
  if (re.test(path)) return true;
  if (!isDir) return false;
  if (re.test(`${path}/`)) return true;
  // A trailing "/**" should also exclude the directory itself.
  if (pattern.endsWith("/**") && globToRegExp(`${pattern.slice(0, -3)}/`).test(`${path}/`)) {
    return true;
  }
  return false;
}

export function isExcluded(rootName, relPath, isDir = false) {
  for (const rule of EXCLUDE_RULES) {
    if (rule.roots && !rule.roots.includes(rootName)) continue;
    for (const pattern of rule.patterns) {
      if (matchPattern(pattern, relPath, isDir)) return true;
    }
  }
  return false;
}

export function normalizeRelPath(path) {
  if (typeof path !== "string") throw new TypeError("path must be a string");
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (normalized === "" || normalized === ".") throw new TypeError("empty path");
  const segments = normalized.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new TypeError(`unsafe relative path: ${path}`);
  }
  return normalized;
}