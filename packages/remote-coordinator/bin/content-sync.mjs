// Content-sync CLI: bootstrap, sync, verify-local, verify-remotes, status, watch.
//
// Secrets are never logged: the encryption key is read from an environment
// variable and the blobs on B2/Proton are AES-256-GCM ciphertext. Git commits
// exclude secrets (see src/content-sync/git-sync.mjs).

import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { basename } from "node:path";
import {
  syncOnce,
  bootstrapOnce,
  verifyLocal,
  verifyRemotes,
  watchOnce,
  status,
} from "../src/content-sync/orchestrator.mjs";
import { defaultRoots } from "../src/content-sync/config.mjs";

const SELF = basename(process.argv[1]);

function resolveRoots(cliRoots) {
  const roots = [];
  for (const entry of cliRoots ?? []) {
    const m = /^([A-Za-z0-9_]+)=(.*)$/.exec(entry);
    if (!m) throw new Error(`invalid --root "${entry}": expected NAME=PATH`);
    roots.push({ name: m[1], path: m[2] });
  }
  return roots.length ? roots : defaultRoots();
}

function resolveKey(values) {
  const raw = values.key ?? process.env[values["key-env"] ?? "CONTENT_KEY_B64"] ?? "";
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("key must decode to exactly 32 bytes (set CONTENT_KEY_B64 or --key)");
  }
  return key;
}

function resolveTargets(values) {
  const targets = [];
  if (values.b2Remote ?? process.env.CONTENT_B2_REMOTE) {
    targets.push({
      name: "b2",
      remote: values.b2Remote ?? process.env.CONTENT_B2_REMOTE,
      path: values.b2Path ?? process.env.CONTENT_B2_PATH ?? "coord-content/store",
    });
  }
  if (values.protonRemote ?? process.env.CONTENT_PROTON_REMOTE) {
    targets.push({
      name: "proton",
      remote: values.protonRemote ?? process.env.CONTENT_PROTON_REMOTE,
      path: values.protonPath ?? process.env.CONTENT_PROTON_PATH ?? "coord-content/store",
    });
  }
  return targets;
}

function statusOf(cmd) {
  switch (cmd) {
    case "sync":
      return syncOnce;
    case "bootstrap":
      return bootstrapOnce;
    case "verify-local":
      return verifyLocal;
    case "verify-remotes":
      return verifyRemotes;
    case "status":
      return status;
    case "watch":
      return watchOnce;
    default:
      throw new Error(`unknown command: ${cmd}`);
  }
}

export async function main(argv) {
  const { values, positionals } = parseArgs(argv, {
    allowPositionals: true,
    tokens: {
      root: { type: "string", multiple: true },
      store: { type: "string" },
      "key-env": { type: "string", default: "CONTENT_KEY_B64" },
      key: { type: "string" },
      "key-id": { type: "string" },
      "node-id": { type: "string" },
      "b2-remote": { type: "string" },
      "b2-path": { type: "string" },
      "proton-remote": { type: "string" },
      "proton-path": { type: "string" },
      "chunk-size": { type: "string" },
      "git-repo": { type: "string" },
      "no-git": { type: "boolean", default: false },
      "git-message": { type: "string" },
      "git-remote": { type: "string" },
      "skip-if-ready": { type: "boolean", default: false },
      prune: { type: "boolean", default: true },
      "no-destructive": { type: "boolean", default: false },
      "allow-local": { type: "boolean", default: false },
      "interval-ms": { type: "string", default: "5000" },
      "debounce-ms": { type: "string", default: "5000" },
      "retry-every-ms": { type: "string", default: "60000" },
      json: { type: "boolean", default: false },
    },
  });

  const command = positionals[0];
  if (!command) {
    console.error(`Usage: ${SELF} <sync|bootstrap|verify-local|verify-remotes|status|watch> [options]`);
    process.exit(2);
  }

  const roots = resolveRoots(values.root ?? undefined);
  const key = resolveKey(values);
  const targets = resolveTargets(values);
  const opts = {
    roots,
    storeDir: values.store ?? process.env.CONTENT_STORE_DIR ?? "/data/.content-sync/store",
    key,
    keyId: values["key-id"] ?? process.env.CONTENT_KEY_ID ?? "default",
    nodeId: values["node-id"] ?? process.env.CONTENT_NODE_ID,
    b2Remote: values.b2Remote ?? process.env.CONTENT_B2_REMOTE ?? "b2:",
    b2Path: values.b2Path ?? process.env.CONTENT_B2_PATH ?? "coord-content/store",
    protonRemote: values.protonRemote ?? process.env.CONTENT_PROTON_REMOTE ?? "protondrive:",
    protonPath: values.protonPath ?? process.env.CONTENT_PROTON_PATH ?? "coord-content/store",
    chunkSize: values["chunk-size"] ? Number(values["chunk-size"]) : undefined,
    gitRepo: values["git-repo"] ?? process.env.CONTENT_GIT_REPO,
    git: !values["no-git"],
    gitMessage: values["git-message"],
    gitRemote: values["git-remote"],
    skipIfReady: values["skip-if-ready"],
    prune: values.prune,
    destructive: !values["no-destructive"],
    allowLocal: values["allow-local"],
    intervalMs: Number(values["interval-ms"]),
    debounceMs: Number(values["debounce-ms"]),
    retryEveryMs: Number(values["retry-every-ms"]),
  };

  const run = statusOf(command);

  const output = JSON.stringify(await run(opts), null, 2) + "\n";
  process.stdout.write(output);
  process.exit(0);
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(JSON.stringify({ error: err.message, stack: err.stack }));
    process.exit(1);
  });
}