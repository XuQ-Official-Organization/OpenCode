// Content-sync CLI: bootstrap, sync, verify-local, verify-remotes, status, watch.
//
// Secrets are never logged: the encryption key is read from an environment
// variable and the blobs in the content remote (B2) are AES-256-GCM ciphertext.
// Git commits
// exclude secrets (see src/content-sync/git-sync.mjs).

import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { basename, join } from "node:path";
import { existsSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import {
  syncOnce,
  bootstrapOnce,
  verifyLocal,
  verifyRemotes,
  watchOnce,
  status,
} from "../src/content-sync/orchestrator.mjs";
import { createLease } from "../src/content-sync/lease.mjs";
import { defaultRoots } from "../src/content-sync/config.mjs";
import { readCurrent } from "../src/content-sync/crypto-store.mjs";
import { readReady } from "../src/content-sync/restore.mjs";
import { readRemoteJson } from "../src/content-sync/remote.mjs";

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

function parseSecondaryRemotes(values) {
  const parsed = [];
  const secondaryList = String(values.secondaryRemotes ?? process.env.CONTENT_SECONDARY_REMOTES ?? "").trim();
  if (!secondaryList) return parsed;
  let index = 0;
  for (const entry of secondaryList.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    const remote = colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx);
    const path = colonIdx === -1 ? undefined : trimmed.slice(colonIdx + 1);
    if (!remote || !remote.trim()) continue;
    index += 1;
    parsed.push({
      name: `secondary-${index}`,
      remote: remote.trim(),
      path: path ? path.trim() : values.secondaryPath ?? process.env.CONTENT_SECONDARY_PATH ?? "coord-content/store",
    });
  }
  return parsed;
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
  // Multi-secondary support via CONTENT_SECONDARY_REMOTES (comma-separated)
  targets.push(...parseSecondaryRemotes(values));

  // Backward compatibility: single CONTENT_SECONDARY_REMOTE
  if (parseSecondaryRemotes(values).length === 0) {
    const secondaryRemote = values.secondaryRemote ?? process.env.CONTENT_SECONDARY_REMOTE;
    if (secondaryRemote && String(secondaryRemote).trim()) {
      targets.push({
        name: "secondary",
        remote: secondaryRemote,
        path: values.secondaryPath ?? process.env.CONTENT_SECONDARY_PATH ?? "coord-content/store",
      });
    }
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
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      root: { type: "string", multiple: true },
      store: { type: "string" },
      "key-env": { type: "string", default: "CONTENT_KEY_B64" },
      key: { type: "string" },
      "key-id": { type: "string" },
      "node-id": { type: "string" },
      "b2-remote": { type: "string" },
      "b2-path": { type: "string" },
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
      "secondary-remote": { type: "string" },
      "secondary-remotes": { type: "string" },
      "secondary-path": { type: "string" },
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
  // Only explicitly configured remotes participate. Empty/unset means "not
  // configured" — never invent a default remote (e.g. "b2:") because that
  // would make a B2-only setup talk to a missing remote and mask the real
  // configuration.
  const b2Remote = values.b2Remote ?? process.env.CONTENT_B2_REMOTE ?? "";
  const opts = {
    roots,
    storeDir: values.store ?? process.env.CONTENT_STORE_DIR ?? "/data/.content-sync/store",
    key,
    keyId: values["key-id"] ?? process.env.CONTENT_KEY_ID ?? "default",
    nodeId: values["node-id"] ?? process.env.CONTENT_NODE_ID,
    b2Remote: b2Remote || undefined,
    b2Path: values.b2Path ?? process.env.CONTENT_B2_PATH ?? "coord-content/store",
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

  if (command === "watch") {
    return runWatch(opts);
  }

  const output = JSON.stringify(await run(opts), null, 2) + "\n";
  process.stdout.write(output);
  process.exit(0);
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function remoteOf(target) {
  return `${target.remote.replace(/\/+$/, "")}/${target.path.replace(/^\/+/, "")}`;
}

async function runWatch(opts) {
  const store =
    opts.storeDir ??
    process.env.CONTENT_STORE_DIR ??
    (existsSync("/data") ? "/data/.content-sync/store" : join(tmpdir(), "content-sync-store"));
  const b2Remote = opts.b2Remote ?? process.env.CONTENT_B2_REMOTE ?? "";
  const secondaryRemote = opts.secondaryRemote ?? process.env.CONTENT_SECONDARY_REMOTE ?? "";
  const targets = [];
  if (b2Remote) targets.push({ remote: b2Remote, path: opts.b2Path ?? "coord-content/store", name: "b2" });
  if (secondaryRemote) targets.push({ remote: secondaryRemote, path: opts.secondaryPath ?? process.env.CONTENT_SECONDARY_PATH ?? "coord-content/store", name: "secondary" });
  if (targets.length === 0) {
    throw new Error("watch: no remotes configured (set CONTENT_B2_REMOTE or pass --b2-remote)");
  }

  // The writer lease lives on the primary remote that already holds content
  // (B2). If nothing is published yet, use the first target so the first
  // node to bootstrap also claims the lease.
  let leaseRemote = null;
  let leasePath = "coord-content/store";
  for (const t of targets) {
    try {
      const cur = readRemoteJson(remoteOf(t), "current.json");
      if (cur && cur.hash) {
        leaseRemote = t.remote;
        leasePath = t.path;
        break;
      }
    } catch {
      // remote not reachable / empty yet: keep trying
    }
  }
  if (!leaseRemote) leaseRemote = targets[0].remote;
  if (!leasePath) leasePath = targets[0].path;

  const nodeId = opts.nodeId ?? process.env.CONTENT_NODE_ID ?? hostname();
  const ttlMs = Number(opts["lease-ttl-ms"] ?? process.env.CONTENT_LEASE_TTL_MS ?? 60_000);
  const pollMs = Number(opts["lease-poll-ms"] ?? process.env.CONTENT_LEASE_POLL_MS ?? 10_000);
  const lease = createLease({ remote: leaseRemote, remotePath: `${leasePath}/_coordinator/writer.json`, nodeId, ttlMs });

  const retryEveryMs = Number(opts.retryEveryMs ?? 60_000);

  while (true) {
    // Make sure this node has restored content before it is allowed to write.
    let ready = readReady(store);
    let current = readCurrent(store);
    if (!ready && !current) {
      console.error(`content-sync-watch: no local content; attempting bootstrap from ${targets.map((t) => t.name).join(",")}`);
      try {
        const b = bootstrapOnce({ ...opts, prune: false });
        if (b.ok) {
          ready = readReady(store);
          current = readCurrent(store);
          console.error(`content-sync-watch: bootstrapped from ${b.source} manifest=${b.manifestHash}`);
        } else {
          console.error(`content-sync-watch: bootstrap not ready yet, retrying in ${retryEveryMs}ms`);
          await sleepMs(retryEveryMs);
          continue;
        }
      } catch (e) {
        console.error(`content-sync-watch: bootstrap error: ${e.message}; retrying in ${retryEveryMs}ms`);
        await sleepMs(retryEveryMs);
        continue;
      }
    }

    const got = await lease.acquire();
    if (!got) {
      console.error(`content-sync-watch: writer lease held by another node; polling every ${pollMs}ms`);
      await sleepMs(pollMs);
      continue;
    }

    let leaseLost = false;
    const timer = setInterval(() => {
      try {
        if (!lease.renew()) leaseLost = true;
      } catch {
        leaseLost = true;
      }
    }, Math.max(1000, Math.floor(ttlMs / 3)));
    timer.unref?.();

    try {
      const result = await watchOnce(opts, {
        shouldStop: () => !lease.isHeld() || leaseLost,
        log: (msg) => console.error(`content-sync-watch: ${msg}`),
      });
      if (result.stopped && !lease.isHeld()) {
        console.error("content-sync-watch: yielded writer lease to another node");
      }
    } finally {
      clearInterval(timer);
      if (lease.isHeld()) {
        try { await lease.release(); } catch { /* ignore */ }
      }
    }

    await sleepMs(5_000);
  }
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(JSON.stringify({ error: err.message, stack: err.stack }));
    process.exit(1);
  });
}