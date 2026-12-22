#!/usr/bin/env node
// Remote coordinator CLI (WS-01/06/13 operations entrypoint).
// The daemon password is generated or read once, then written to OpenCode service config.
// Coordinator secrets come from environment variables (never argv or git); the
// Exit codes: 0 ok · 2 preflight/config refusal · 3 usage/secret error · 1 runtime error.

import { Ledger } from "../src/ledger.mjs";
import { createEncryptedBackup, verifyRestore, decryptBytes, sha256Hex } from "../src/backup.mjs";
import {
  runCheckpoint, runBootRecovery, runBestEffortCheckpoint, probeLocalLedger,
  CHECKPOINT_MANIFEST_KEY, CHECKPOINT_PAYLOAD_KEY,
} from "../src/checkpoint.mjs";
import {
  snapshotSessionToPeer, restoreSessionFromPeer, defaultRoots, probeRootState,
} from "../src/session-snapshot.mjs";
import { createD1Adapter } from "../src/adapters/cloudflare-d1.mjs";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";
import { createPeerNodeStore } from "../src/adapters/backup-peer.mjs";
import { createPeerNodeServer, createHttpPeerTransport } from "../src/adapters/peer-node-server.mjs";
import { buildLaunchPlan, preflight, createSupervisor, buildDaemonEnv, daemonBasicAuthHeader, writeDaemonServiceConfig, PINNED_OPENCODE_VERSION } from "../src/supervisor.mjs";
import { quotaState } from "../src/quota.mjs";
import { createMonitor, createHealthProber, createProbeStore } from "../src/monitor-live.mjs";
import { redactSecrets } from "../src/redact.mjs";
import { spawn } from "node:child_process";
import { createSecureContext } from "node:tls";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { readReady } from "../src/content-sync/restore.mjs";

const USAGE = `Usage: remote-coordinator <command> [options]
Commands:
  init-db <path>                                   Create/open SQLite ledger at <path>
  backup <dbPath> <payloadPath> --key-env NAME     Encrypted snapshot (key = base64 32B in env NAME)
  restore <payloadPath> <targetPath> --key-env NAME --manifest <manifest.json>
  checkpoint-take <dbPath> --key-env NAME --peer-url-env NAME --peer-token-env NAME --peer-id ID --d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME
                                                    Encrypted checkpoint using the live Cloudflare D1 writer authority
  checkpoint-boot <dbPath> --key-env NAME --peer-url-env NAME --peer-token-env NAME --peer-id ID [--d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME] [--allow-bootstrap]
                                                    Keep valid local; otherwise require live D1 writer authority before restore
  session-snapshot --data-dir PATH --config-dir PATH [--db-path PATH] --key-env NAME --session-peer-url-env NAME --session-peer-token-env NAME --session-peer-id ID [--snapshot-id ID] [--fencing-epoch N]
                                                    Encrypted OpenCode session snapshot (data+config) to the authenticated peer; read-back verified
  session-boot --data-dir PATH --config-dir PATH [--db-path PATH] --key-env NAME --session-peer-url-env NAME --session-peer-token-env NAME --session-peer-id ID [--allow-session-bootstrap]
                                                    Restore session data+config from peer when local is missing/corrupt; fail-closed unless --allow-session-bootstrap
  peer-node --dir PATH --peer-token-env NAME [--d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME] [--port N] [--max-bytes N]
                                                    Authenticated peer object receiver (loopback; checkpoint server side)
  quota --used N --limit N                         Print quota threshold state as JSON
  serve --binary <path> --port N --origin-auth-token-env NAME [--ingress-port N] [--sha256 HEX] [--tls-key F --tls-cert F] [--daemon-password-env NAME] [--monitor-token-env NAME] [--daemon-env-passthrough A,B] [--checkpoint-ledger PATH --checkpoint-key-env NAME --peer-url-env NAME --peer-token-env NAME --peer-id ID --d1-account-id-env NAME --d1-database-id-env NAME --d1-token-env NAME [--checkpoint-every-ms N]] [--session-data-dir PATH --session-config-dir PATH --session-key-env NAME --session-peer-url-env NAME --session-peer-token-env NAME --session-peer-id ID [--session-peer-port N] [--session-snapshot-every-ms N] [--allow-session-bootstrap]]
                                                    Preflight-gated daemon serve (refuses without pinned binary; waits for real readiness)
  --help                                           Show this help
Secrets: supplied via environment variables only. Exit: 0 ok, 2 refusal, 3 usage/secret, 1 error.`;

// Final log boundary: every string reaching stdout — success objects AND
// failure objects alike — is secret-redacted first. Success payloads carry
// argv-derived strings too (init-db path, backup --writer in the manifest),
// so redacting only the failure path would leak a mis-pasted credential
// exactly when the command "succeeded".
const redactStringsDeep = (v) => {
  if (typeof v === "string") return redactSecrets(v);
  if (Array.isArray(v)) return v.map(redactStringsDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactStringsDeep(x)]));
  return v;
};
const out = (obj) => console.log(JSON.stringify(redactStringsDeep(obj)));
const fail = (code, obj) => { out(obj); process.exit(code); };

function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}
function secretKey(envName) {
  if (!envName) fail(3, { ok: false, reason: "missing --key-env/--token-env" });
  const raw = process.env[envName];
  if (!raw) fail(3, { ok: false, reason: `secret env var ${envName} is not set` });
  // Canonical base64 only: Buffer.from(.., "base64") silently ignores
  // invalid characters and missing padding, so unpadded, whitespace-wrapped
  // or junk-suffixed spellings would all decode to the same 32-byte key.
  // Exactly one spelling per key keeps backup/restore unambiguous — a
  // corrupted paste fails here (exit 3) instead of encrypting under a
  // silently different key.
  const canonical = raw.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(canonical) || canonical.length % 4 !== 0) {
    fail(3, { ok: false, reason: `secret ${envName} must be canonical base64 (44 chars incl. '=' padding, no whitespace)` });
  }
  const key = Buffer.from(canonical, "base64");
  if (key.length !== 32 || key.toString("base64") !== canonical) {
    fail(3, { ok: false, reason: `secret ${envName} must decode to 32 bytes (canonical base64)` });
  }
  return key;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    console.log(USAGE);
    process.exit(cmd ? 0 : 2);
  }

  if (cmd === "init-db") {
    const path = args[1];
    if (!path) fail(3, { ok: false, reason: "init-db requires <path>" });
    const l = new Ledger(path);
    l.close();
    out({ ok: true, command: "init-db", path });
    return;
  }

  if (cmd === "backup") {
    const [dbPath, payloadPath] = [args[1], args[2]];
    if (!dbPath || !payloadPath) fail(3, { ok: false, reason: "backup requires <dbPath> <payloadPath>" });
    const key = secretKey(argValue(args, "--key-env"));
    const fencingEpoch = Number(argValue(args, "--epoch") ?? 0);
    if (!Number.isInteger(fencingEpoch) || fencingEpoch < 0) fail(3, { ok: false, reason: "--epoch must be a non-negative integer" });
    const manifest = createEncryptedBackup(dbPath, payloadPath, key, {
      snapshotId: `cli-${Date.now()}`,
      writerWorkerId: argValue(args, "--writer") ?? "cli",
      fencingEpoch,
      now: Date.now(),
    });
    out({ ok: true, command: "backup", manifest });
    return;
  }

  if (cmd === "restore") {
    const [payloadPath, targetPath] = [args[1], args[2]];
    const manifestPath = argValue(args, "--manifest");
    if (!payloadPath || !targetPath || !manifestPath) fail(3, { ok: false, reason: "restore requires <payloadPath> <targetPath> --manifest <file>" });
    const key = secretKey(argValue(args, "--key-env"));
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (verifyRestore(payloadPath, key, manifest) !== true) fail(1, { ok: false, reason: "restore verification failed" });
    const plain = decryptBytes(JSON.parse(readFileSync(payloadPath, "utf8")), key);
    if (sha256Hex(plain) !== manifest.sha256) fail(1, { ok: false, reason: "sha256 mismatch" });
    if (plain.length !== manifest.size) fail(1, { ok: false, reason: "size mismatch" });
    // Atomic publish: verification finished in memory; a crash mid-write
    // leaves the temp sibling, never a partial DB at the target path.
    const tmpPath = `${targetPath}.restore.tmp`;
    try {
      writeFileSync(tmpPath, plain);
      renameSync(tmpPath, targetPath);
    } catch (e) {
      try { rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
      throw e;
    }
    out({ ok: true, command: "restore", restoredPath: targetPath, sha256: manifest.sha256, restoreVerified: true });
    return;
  }

  if (cmd === "quota") {
    const used = Number(argValue(args, "--used"));
    const limit = Number(argValue(args, "--limit"));
    if (!Number.isFinite(used) || !Number.isFinite(limit) || used < 0 || limit <= 0) {
      fail(3, { ok: false, reason: "quota requires --used >= 0 and --limit > 0" });
    }
    out({ ok: true, state: quotaState(used, limit) });
    return;
  }

  // Authenticated peer-node store for checkpoint commands. Payloads use
  // /objects/*; writer authority and the latest manifest use dedicated
  // authenticated control endpoints backed by the peer's transactional
  // SQLite control DB. The peer-node server must be started with D1
  // authority-verification env flags before checkpoint activation is allowed.
  function checkpointPeerStore() {
    const urlEnv = argValue(args, "--peer-url-env");
    const tokenEnv = argValue(args, "--peer-token-env");
    const peerId = argValue(args, "--peer-id");
    const base = urlEnv ? process.env[urlEnv] : undefined;
    const token = tokenEnv ? process.env[tokenEnv] : undefined;
    if (!base || !token || !peerId) {
      fail(3, { ok: false, reason: "checkpoint commands require --peer-url-env/--peer-token-env with env vars set, plus --peer-id" });
    }
    let transport;
    try { transport = createHttpPeerTransport({ baseUrl: base }); }
    catch { fail(3, { ok: false, reason: "--peer-url-env value must be a valid http(s) URL" }); }
    return createPeerNodeStore({
      peerId,
      authHeader: `Bearer ${token}`,
      transport,
    });
  }

  function sessionPeerStore() {
    const urlEnv = argValue(args, "--session-peer-url-env");
    const tokenEnv = argValue(args, "--session-peer-token-env");
    const peerId = argValue(args, "--session-peer-id");
    const base = urlEnv ? process.env[urlEnv] : undefined;
    const token = tokenEnv ? process.env[tokenEnv] : undefined;
    if (!base || !token || !peerId) {
      fail(3, { ok: false, reason: "session snapshot requires --session-peer-url-env/--session-peer-token-env with env vars set, plus --session-peer-id" });
    }
    let transport;
    try { transport = createHttpPeerTransport({ baseUrl: base }); }
    catch { fail(3, { ok: false, reason: "--session-peer-url-env value must be a valid http(s) URL" }); }
    return createPeerNodeStore({
      peerId,
      authHeader: `Bearer ${token}`,
      transport,
    });
  }

  function createCheckpointAuthorityLedger() {
    const accountEnv = argValue(args, "--d1-account-id-env");
    const databaseEnv = argValue(args, "--d1-database-id-env");
    const tokenEnv = argValue(args, "--d1-token-env");
    const accountId = accountEnv ? process.env[accountEnv] : undefined;
    const databaseId = databaseEnv ? process.env[databaseEnv] : undefined;
    const apiToken = tokenEnv ? process.env[tokenEnv] : undefined;
    if (!accountId || !databaseId || !apiToken) {
      throw new Error("Cloudflare D1 account, database, and API-token environment variables are required");
    }
    return new D1Ledger(createD1Adapter({ accountId, databaseId, apiToken }));
  }

  async function checkpointWriterAuthority() {
    try {
      const ledger = createCheckpointAuthorityLedger();
      const authority = await ledger.getWriterAuthority(Date.now());
      if (!authority) fail(2, { ok: false, reason: "Cloudflare D1 has no active, enrolled writer with an unexpired lease; checkpoint operation refused" });
      return authority;
    } catch {
      fail(2, { ok: false, reason: "Cloudflare D1 fencing-authority lookup failed; checkpoint operation refused" });
    }
  }

  if (cmd === "checkpoint-take" || cmd === "checkpoint-boot") {
    const dbPath = args[1];
    if (!dbPath) fail(3, { ok: false, reason: `${cmd} requires <dbPath>` });
    const key = secretKey(argValue(args, "--key-env"));
    const store = checkpointPeerStore();
    if (cmd === "checkpoint-take") {
      const authority = await checkpointWriterAuthority();
      const m = await runCheckpoint({
        ledgerPath: dbPath, store, key,
        writerWorkerId: authority.writerWorkerId,
        fencingEpoch: authority.fencingEpoch,
        verifyWriterAuthority: async () => {
          const current = await checkpointWriterAuthority();
          return current.writerWorkerId === authority.writerWorkerId &&
            current.fencingEpoch === authority.fencingEpoch &&
            current.leaseExpiresAt > Date.now();
        },
        requirePeerAuthority: true,
      });
      out({
        ok: true, command: cmd, sha256: m.sha256, size: m.size, takenAt: m.takenAt,
        writerWorkerId: m.writerWorkerId, fencingEpoch: m.fencingEpoch,
        readBackVerified: m.readBackVerified,
      });
    } else {
      // A boot is not complete merely because a prior checkpoint can be
      // restored. Reconcile the current D1 writer with peer authority, then
      // publish a fresh checkpoint at that epoch before the daemon starts.
      const authority = await checkpointWriterAuthority();
      const verifyWriterAuthority = async () => {
        const current = await checkpointWriterAuthority();
        return current.writerWorkerId === authority.writerWorkerId &&
          current.fencingEpoch === authority.fencingEpoch &&
          current.leaseExpiresAt > Date.now();
      };
      const r = await runBootRecovery({
        ledgerPath: dbPath, store, key,
        allowBootstrap: args.includes("--allow-bootstrap"),
        expectedWriterWorkerId: authority.writerWorkerId,
        expectedFencingEpoch: authority.fencingEpoch,
        verifyWriterAuthority,
        requirePeerAuthority: true,
      });
      const checkpoint = await runCheckpoint({
        ledgerPath: dbPath, store, key,
        writerWorkerId: authority.writerWorkerId,
        fencingEpoch: authority.fencingEpoch,
        verifyWriterAuthority,
        requirePeerAuthority: true,
      });
      out({
        ok: true, command: cmd, action: r.action, sha256: r.sha256 ?? null,
        snapshotId: r.snapshotId ?? null, writerWorkerId: authority.writerWorkerId,
        fencingEpoch: authority.fencingEpoch, quarantined: !!r.quarantinedPath,
        manifestSource: r.manifestSource ?? null,
        checkpointSnapshotId: checkpoint.snapshotId,
        checkpointReadBackVerified: checkpoint.readBackVerified,
      });
    }
    return;
  }

  if (cmd === "session-snapshot") {
    const dataDir = argValue(args, "--data-dir");
    const configDir = argValue(args, "--config-dir");
    const dbPath = argValue(args, "--db-path");
    if (!dataDir || !configDir) {
      fail(3, { ok: false, reason: "session-snapshot requires --data-dir and --config-dir" });
    }
    const key = secretKey(argValue(args, "--key-env"));
    const snapshotId = argValue(args, "--snapshot-id") ?? randomUUID();
    const fencingEpoch = Number(argValue(args, "--fencing-epoch") ?? 0);
    if (!Number.isInteger(fencingEpoch) || fencingEpoch < 0) {
      fail(3, { ok: false, reason: "--fencing-epoch must be a non-negative integer" });
    }
    const roots = defaultRoots({ dataDir, configDir, dbPath });
    const store = sessionPeerStore();
    const m = await snapshotSessionToPeer({
      roots, store, key, snapshotId, writerWorkerId: "cli", fencingEpoch,
    });
    out({
      ok: true, command: "session-snapshot", snapshotId: m.snapshotId, takenAt: m.takenAt,
      writerWorkerId: m.writerWorkerId, fencingEpoch: m.fencingEpoch,
      payloadKey: m.payloadKey, payloadSha256: m.payloadSha256, payloadSize: m.payloadSize,
      gzipSha256: m.gzipSha256, gzipSize: m.gzipSize,
      archiveSha256: m.archiveSha256, archiveSize: m.archiveSize,
      entryCount: m.entryCount, roots: m.roots, skippedCount: m.skippedCount,
      readBackVerified: m.readBackVerified,
    });
    return;
  }

  if (cmd === "session-boot") {
    const dataDir = argValue(args, "--data-dir");
    const configDir = argValue(args, "--config-dir");
    const dbPath = argValue(args, "--db-path");
    if (!dataDir || !configDir) {
      fail(3, { ok: false, reason: "session-boot requires --data-dir and --config-dir" });
    }
    const key = secretKey(argValue(args, "--key-env"));
    const roots = defaultRoots({ dataDir, configDir, dbPath });
    const store = sessionPeerStore();
    const r = await restoreSessionFromPeer({
      roots, store, key, allowBootstrap: args.includes("--allow-session-bootstrap"),
    });
    out({
      ok: true, command: "session-boot", action: r.action,
      restoredRoots: r.restoredRoots ?? [], quarantined: r.quarantined ?? [],
      snapshotId: r.snapshotId ?? null, takenAt: r.takenAt ?? null,
      writerWorkerId: r.writerWorkerId ?? null, fencingEpoch: r.fencingEpoch ?? null,
      states: r.states ?? [],
    });
    return;
  }

  if (cmd === "peer-node") {
    // Authenticated peer object receiver (server side of the checkpoint
    // contract). Loopback-only bind; expose via tunnel/ingress at G3,
    // never a public bind. Token arrives via an operator-named env var.
    const dir = argValue(args, "--dir");
    const tokenEnv = argValue(args, "--peer-token-env") ?? argValue(args, "--token-env");
    const token = tokenEnv ? process.env[tokenEnv] : undefined;
    if (!dir) fail(3, { ok: false, reason: "peer-node requires --dir <object-root>" });
    if (!token) fail(3, { ok: false, reason: `peer-node requires --peer-token-env NAME with ${tokenEnv ?? "<unset>"} set in env` });
    const portRaw = argValue(args, "--port");
    const port = portRaw === undefined ? 0 : Number(portRaw);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      fail(3, { ok: false, reason: "peer-node requires --port integer 0..65535 (0 = ephemeral)" });
    }
    const maxRaw = argValue(args, "--max-bytes");
    const maxBytes = maxRaw === undefined ? undefined : Number(maxRaw);
    if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes <= 0)) {
      fail(3, { ok: false, reason: "peer-node requires --max-bytes positive integer" });
    }
    const d1AccountEnv = argValue(args, "--d1-account-id-env");
    const d1DatabaseEnv = argValue(args, "--d1-database-id-env");
    const d1TokenEnv = argValue(args, "--d1-token-env");
    const d1Flags = [d1AccountEnv, d1DatabaseEnv, d1TokenEnv];
    const hasD1Flags = d1Flags.some((value) => value !== undefined);
    if (hasD1Flags && d1Flags.some((value) => !value)) {
      fail(3, { ok: false, reason: "peer-node authority verification requires all three D1 environment-name flags" });
    }
    let authorityVerifier;
    if (hasD1Flags) {
      const accountId = process.env[d1AccountEnv];
      const databaseId = process.env[d1DatabaseEnv];
      const apiToken = process.env[d1TokenEnv];
      if (!accountId || !databaseId || !apiToken) {
        fail(3, { ok: false, reason: "peer-node authority verification requires the named D1 environment variables to be set" });
      }
      let d1Ledger;
      try { d1Ledger = new D1Ledger(createD1Adapter({ accountId, databaseId, apiToken })); }
      catch (e) { fail(3, { ok: false, reason: redactSecrets(String(e?.message ?? e)) }); }
      authorityVerifier = async ({ writerWorkerId, fencingEpoch }) => {
        const authority = await d1Ledger.getWriterAuthority(Date.now());
        return !!authority &&
          authority.writerWorkerId === writerWorkerId &&
          authority.fencingEpoch === fencingEpoch &&
          authority.leaseExpiresAt > Date.now();
      };
    }
    let peer;
    try {
      peer = createPeerNodeServer({
        directory: dir, token,
        ...(maxBytes !== undefined ? { maxBytes } : {}),
        ...(authorityVerifier ? { authorityVerifier } : {}),
      });
    } catch (e) {
      fail(3, { ok: false, reason: redactSecrets(String(e?.message ?? e)) });
    }
    const bound = await peer.listen({ port });
    out({ ok: true, command: "peer-node", host: bound.host, port: bound.port, directory: dir, authorityEnabled: !!authorityVerifier });
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      await peer.close();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    setInterval(() => {}, 1 << 30);
    return;
  }

  if (cmd === "serve") {
    const binary = argValue(args, "--binary");
    const port = Number(argValue(args, "--port") ?? 4096);
    const tokenEnv = argValue(args, "--origin-auth-token-env") ?? argValue(args, "--token-env");
    if (!binary) fail(3, { ok: false, reason: "serve requires --binary <pinned opencode path>" });
    // Private Worker-to-origin token must exist in env (value never printed); clients never receive it.
    const originAuthToken = tokenEnv ? process.env[tokenEnv] : undefined;
    if (typeof originAuthToken !== "string" || originAuthToken.length < 32) fail(3, { ok: false, reason: `serve requires --origin-auth-token-env NAME with a 32+ character secret in env` });
    // Validate/read ALL ingress configuration BEFORE starting the daemon:
    // a config failure must never orphan a running child process.
    const ingressPort = Number(argValue(args, "--ingress-port") ?? 8080);
    if (!Number.isInteger(ingressPort) || ingressPort < 1 || ingressPort > 65_535) {
      fail(3, { ok: false, reason: `serve requires --ingress-port 1..65535 (got ${argValue(args, "--ingress-port") ?? "8080"})` });
    }
    const tlsKeyPath = argValue(args, "--tls-key");
    const tlsCertPath = argValue(args, "--tls-cert");
    if (Boolean(tlsKeyPath) !== Boolean(tlsCertPath)) {
      fail(3, { ok: false, reason: "serve requires --tls-key and --tls-cert together" });
    }
    // TLS material is validated HERE, before preflight/spawn (the invariant
    // above): unreadable files or unparseable PEM are config refusals
    // (exit 3, stable reason, file content never echoed) — not a daemon
    // that starts successfully and only then fails ingress creation.
    let tls = null;
    if (tlsKeyPath && tlsCertPath) {
      try {
        tls = { key: readFileSync(tlsKeyPath), cert: readFileSync(tlsCertPath) };
      } catch {
        fail(3, { ok: false, reason: "serve requires readable --tls-key/--tls-cert files" });
      }
      try {
        createSecureContext({ key: tls.key, cert: tls.cert });
      } catch {
        fail(3, { ok: false, reason: "serve requires valid TLS key/cert PEM pair" });
      }
    }
    // Dedicated daemon password: generated if no explicit source is named,
    // never printed and never placed in the child environment. OpenCode v2.6.4
    // --service reads it from service.json; ingress receives a separate
    // daemon-only Basic header. Coordinator ingress/basic secrets are never
    // substituted for it.
    const daemonPasswordEnv = argValue(args, "--daemon-password-env");
    const daemonPassword = daemonPasswordEnv ? process.env[daemonPasswordEnv] : randomBytes(32).toString("base64url");
    if (daemonPasswordEnv && !daemonPassword) {
      fail(3, { ok: false, reason: `serve requires --daemon-password-env NAME with ${daemonPasswordEnv} set in env (value never printed)` });
    }
    const monitorTokenEnv = argValue(args, "--monitor-token-env");
    if (monitorTokenEnv && (typeof process.env[monitorTokenEnv] !== "string" || process.env[monitorTokenEnv].length < 32)) {
      fail(3, { ok: false, reason: `serve requires env var ${monitorTokenEnv} named by --monitor-token-env to be 32+ characters` });
    }
    // Optional ephemeral-host checkpointing (final + periodic): an
    // all-or-nothing flag group validated BEFORE preflight/spawn like
    // the rest of the ingress config, so a bad group can never orphan
    // a running daemon. The peer store builder fails closed (exit 3)
    // on any missing env var.
    const checkpointLedger = argValue(args, "--checkpoint-ledger");
    const checkpointKeyEnv = argValue(args, "--checkpoint-key-env");
    const checkpointEveryMsRaw = argValue(args, "--checkpoint-every-ms");
    const d1AccountEnv = argValue(args, "--d1-account-id-env");
    const d1DatabaseEnv = argValue(args, "--d1-database-id-env");
    const d1TokenEnv = argValue(args, "--d1-token-env");
    const hasCheckpointFlags = [checkpointLedger, checkpointKeyEnv, argValue(args, "--peer-url-env"), argValue(args, "--peer-token-env"), argValue(args, "--peer-id"), d1AccountEnv, d1DatabaseEnv, d1TokenEnv].some((v) => v !== undefined);
    let checkpoint = null;
    if (hasCheckpointFlags) {
      if (!checkpointLedger || !checkpointKeyEnv || !d1AccountEnv || !d1DatabaseEnv || !d1TokenEnv) {
        fail(3, { ok: false, reason: "serve checkpointing requires checkpoint, peer, and Cloudflare D1 authority flag groups" });
      }
      let everyMs = null;
      if (checkpointEveryMsRaw !== undefined) {
        everyMs = Number(checkpointEveryMsRaw);
        if (!Number.isInteger(everyMs) || everyMs < 5000) {
          fail(3, { ok: false, reason: "serve requires --checkpoint-every-ms integer >= 5000" });
        }
      }
      let authorityLedger;
      try { authorityLedger = createCheckpointAuthorityLedger(); }
      catch { fail(2, { ok: false, reason: "serve checkpointing requires valid Cloudflare D1 authority configuration" }); }
      checkpoint = {
        ledgerPath: checkpointLedger, key: secretKey(checkpointKeyEnv),
        store: checkpointPeerStore(), authorityLedger, everyMs,
      };
    } else if (checkpointEveryMsRaw !== undefined) {
      fail(3, { ok: false, reason: "serve requires the checkpoint flag group with --checkpoint-every-ms" });
    }
    // Optional session-data auto-sync (data replication, NOT fencing authority):
    // snapshots OpenCode data+config to the authenticated peer so a provider
    // failure never resets the user's sessions to zero. All-or-nothing flag
    // group, validated before preflight/spawn like the rest of the config.
    const sessionDataDir = argValue(args, "--session-data-dir");
    const sessionConfigDir = argValue(args, "--session-config-dir");
    const sessionKeyEnv = argValue(args, "--session-key-env");
    const sessionPeerUrlEnv = argValue(args, "--session-peer-url-env");
    const sessionPeerTokenEnv = argValue(args, "--session-peer-token-env");
    const sessionPeerId = argValue(args, "--session-peer-id");
    const sessionPeerPortRaw = argValue(args, "--session-peer-port");
    const sessionSnapshotEveryMsRaw = argValue(args, "--session-snapshot-every-ms");
    const sessionAllowBootstrap = args.includes("--allow-session-bootstrap");
    const hasSessionFlags = [sessionDataDir, sessionConfigDir, sessionKeyEnv, sessionPeerUrlEnv, sessionPeerTokenEnv, sessionPeerId, sessionPeerPortRaw, sessionSnapshotEveryMsRaw].some((v) => v !== undefined);
    let session = null;
    if (hasSessionFlags) {
      if (!sessionDataDir || !sessionConfigDir || !sessionKeyEnv || !sessionPeerUrlEnv || !sessionPeerTokenEnv || !sessionPeerId) {
        fail(3, { ok: false, reason: "serve session-snapshot requires --session-data-dir --session-config-dir --session-key-env --session-peer-url-env --session-peer-token-env --session-peer-id" });
      }
      let everyMs = null;
      if (sessionSnapshotEveryMsRaw !== undefined) {
        everyMs = Number(sessionSnapshotEveryMsRaw);
        if (!Number.isInteger(everyMs) || everyMs < 5000) {
          fail(3, { ok: false, reason: "serve requires --session-snapshot-every-ms integer >= 5000" });
        }
      }
      let peerPort = null;
      if (sessionPeerPortRaw !== undefined) {
        peerPort = Number(sessionPeerPortRaw);
        if (!Number.isInteger(peerPort) || peerPort < 1 || peerPort > 65_535) {
          fail(3, { ok: false, reason: "serve requires --session-peer-port integer 1..65535" });
        }
      }
      const sessionKey = secretKey(sessionKeyEnv);
      session = {
        store: sessionPeerStore(), key: sessionKey,
        roots: defaultRoots({ dataDir: sessionDataDir, configDir: sessionConfigDir }),
        everyMs, allowBootstrap: sessionAllowBootstrap, peerPort,
      };
    } else if (sessionSnapshotEveryMsRaw !== undefined || sessionPeerPortRaw !== undefined) {
      fail(3, { ok: false, reason: "serve requires the session flag group with --session-snapshot-every-ms" });
    }
    const plan = buildLaunchPlan({ binaryPath: binary, port, expectedSha256: argValue(args, "--sha256") ?? null });
    if (!plan.ok) fail(2, { ok: false, reason: "invalid-plan", errors: plan.errors });
    const pre = preflight(plan);
    if (!pre.ok) fail(2, { ok: false, reason: "preflight-failed", detail: pre.reason, expectedVersion: PINNED_OPENCODE_VERSION });
    // Boot restore before daemon start (fail-closed): ensure the local OpenCode
    // data+config roots are valid. If missing/corrupt and a peer snapshot
    // exists, restore it; never serve an empty server that looks fresh.
    if (session) {
      try {
        const boot = await restoreSessionFromPeer({
          roots: session.roots, store: session.store, key: session.key,
          allowBootstrap: session.allowBootstrap,
        });
        if (!boot.ok) {
          fail(2, { ok: false, reason: "session-boot-failed", detail: boot.reason ?? "unknown" });
        }
        out({
          ok: true, command: "session-boot", action: boot.action,
          restoredRoots: boot.restoredRoots ?? [], snapshotId: boot.snapshotId ?? null,
          quarantined: boot.quarantined ?? [],
        });
      } catch (e) {
        fail(2, { ok: false, reason: "session-boot-failed", detail: String(e?.message ?? e) });
      }
    }
    // Daemon child gets an explicit minimal env (allow-list + operator-named
    // non-secret passthrough) — never the coordinator's inherited env, so
    // ingress tokens/basic-auth passwords above cannot leak into the daemon.
    const daemonPassthrough = (argValue(args, "--daemon-env-passthrough") ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    let daemonEnv;
    try {
      daemonEnv = buildDaemonEnv(process.env, daemonPassthrough, { daemonPassword });
      // OpenCode v2.6.4 --service reads config.password from service.json.
      // Store the password with mode 0600; never place it in OPENCODE_PASSWORD,
      // which would be inherited by shell/tool processes launched by the agent.
      writeDaemonServiceConfig({ env: daemonEnv, password: daemonPassword, hostname: plan.hostname, port: plan.port });
    } catch (e) {
      fail(3, { ok: false, reason: redactSecrets(String(e?.message ?? e)) });
    }
    // Content-readiness gate for the Worker /readyz probe: this node is
    // content-ready when its content-sync store holds a verified ready
    // marker (manifest + encrypted blobs replicated to B2/Proton). Without
    // configured content remotes the gate is open.
    const contentStoreDir = process.env.CONTENT_STORE_DIR ?? "/data/.content-sync/store";
    const contentReady = async () => {
      if (!process.env.CONTENT_B2_REMOTE && !process.env.CONTENT_PROTON_REMOTE) {
        return { ready: true, reason: "content sync not configured" };
      }
      const ready = readReady(contentStoreDir);
      if (!ready) return { ready: false, reason: "no content ready marker" };
      return { ready: true, reason: "content ready", manifestHash: ready.manifestHash, fileCount: ready.fileCount, bytes: ready.bytes };
    };

    const sup = createSupervisor({
      plan,
      spawnImpl: spawn,
      env: daemonEnv,
      healthProbe: async (url) => {
        // The readiness probe only needs to confirm the daemon is listening
        // on its loopback port. Any HTTP response (even 401/403) means the
        // daemon is up; auth is enforced by the ingress layer, not here.
        // Returning ok:false only on network errors (daemon not running).
        try {
          const r = await fetch(url, {
            signal: AbortSignal.timeout(3000),
            headers: { authorization: daemonBasicAuthHeader(daemonPassword) },
          });
          return { ok: true, status: r.status };
        } catch (e) {
          return { ok: false, status: null, detail: String(e?.message ?? e) };
        }
      },
    });
    const started = sup.start();
    const ready = await sup.waitReady({ timeoutMs: 30_000 });
    if (!ready.ready) {
      await sup.stop();
      fail(2, { ok: false, reason: "daemon-not-ready", detail: ready.reason, pid: started.pid });
    }
    // Authenticated ingress in front of the loopback daemon (composed stack).
    let ingress;
    let boundPort;
    let monitor = null;
    try {
      const { createIngressServer } = await import("../src/ingress-server.mjs");
      // WS-12: wire a live Monitor that probes the daemon's health endpoint
      // on a fixed interval, evaluates circuit breakers, and emits transition
      // alerts. The monitor is unauthenticated-local (probes loopback) but its
      // snapshot endpoint (/monitor) requires ingress auth.
      const healthProbe = createHealthProber({ fetchImpl: fetch, timeoutMs: 3000, headers: { authorization: daemonBasicAuthHeader(daemonPassword) } });
      const probeStore = createProbeStore();
      monitor = createMonitor({
        prober: healthProbe,
        probeStore,
        intervalMs: 60_000,
        ttlMs: 5 * 60 * 1000,
        onAlert: (alert) => {
          // Alert sink: structured JSON to stderr (never stdout, which is
          // reserved for CLI JSON/TAP). Alert content is secret-free by
          // construction (classifyProbeResult strips secrets).
          process.stderr.write(JSON.stringify({ level: "alert", ...alert }) + "\n");
        },
      });
      // Register the local daemon as the first monitored provider.
      monitor.registerProvider({
        providerId: "daemon-local",
        probeUrl: `http://127.0.0.1:${port}/api/info`,
      });
      ingress = createIngressServer({
        upstreamPort: port, originAuthToken, daemonAuthHeader: daemonBasicAuthHeader(daemonPassword), tls,
        monitorToken: monitorTokenEnv ? process.env[monitorTokenEnv] : undefined,
        monitor,
        contentReady,
        originAuthOptional: process.env.ORIGIN_AUTH_OPTIONAL === "true",
        ...(session?.peerPort !== null ? { peerUpstreamPort: session.peerPort, peerUpstreamHost: "127.0.0.1" } : {}),
      });
      boundPort = await ingress.listen(ingressPort);
      // Start the periodic monitor loop after ingress is bound.
      void monitor.start();
    } catch (e) {
      await sup.stop();
      if (monitor) monitor.stop();
      fail(1, { ok: false, reason: "ingress-start-failed", detail: redactSecrets(String(e?.message ?? e)) });
    }
    out({ ok: true, command: "serve", pid: started.pid, port, version: plan.version, ingressPort: boundPort, tls: !!tls });
    // Best-effort auto-checkpoint (ephemeral hosts): serialized by an
    // in-flight flag, time-bounded, never throws into the shutdown path.
    // A failed final checkpoint is reported in the JSON log line but does
    // not change the exit code — confirmed daemon stop stays critical.
    let cpInFlight = false;
    const runCp = async (trigger) => {
      if (!checkpoint || cpInFlight) return;
      cpInFlight = true;
      try {
        const authority = await checkpoint.authorityLedger.getWriterAuthority(Date.now());
        if (!authority) {
          out({ ok: false, command: "checkpoint-auto", trigger, reason: "no-active-d1-writer-authority" });
          return;
        }
        const r = await runBestEffortCheckpoint({
          ledgerPath: checkpoint.ledgerPath, store: checkpoint.store, key: checkpoint.key,
          writerWorkerId: authority.writerWorkerId,
          fencingEpoch: authority.fencingEpoch,
          verifyWriterAuthority: async () => {
            const current = await checkpoint.authorityLedger.getWriterAuthority(Date.now());
            return !!current &&
              current.writerWorkerId === authority.writerWorkerId &&
              current.fencingEpoch === authority.fencingEpoch &&
              current.leaseExpiresAt > Date.now();
          },
          requirePeerAuthority: true,
        });
        out({
          ok: r.ok, command: "checkpoint-auto", trigger,
          writerWorkerId: authority.writerWorkerId, fencingEpoch: authority.fencingEpoch,
          sha256: r.sha256 ?? null, reason: r.reason ?? null,
        });
      } finally { cpInFlight = false; }
    };
    const cpTimer = checkpoint?.everyMs ? setInterval(() => { void runCp("interval"); }, checkpoint.everyMs) : null;
    // Periodic session snapshot: best-effort, never blocks periodic operation.
    let sessionTimer = null;
    const runSessionSnapshot = async (trigger) => {
      if (!session) return;
      try {
        const m = await snapshotSessionToPeer({
          roots: session.roots, store: session.store, key: session.key,
          writerWorkerId: "serve", fencingEpoch: 0,
        });
        out({ ok: true, command: "session-snapshot-auto", trigger, snapshotId: m.snapshotId, entryCount: m.entryCount, readBackVerified: m.readBackVerified });
      } catch (e) {
        // A snapshot failure must never bring down the daemon or block the
        // next interval; it is logged and retried on the next tick.
        out({ ok: false, command: "session-snapshot-auto", trigger, reason: String(e?.message ?? e) });
      }
    };
    if (session?.everyMs) {
      sessionTimer = setInterval(() => { void runSessionSnapshot("interval"); }, session.everyMs);
    }
    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      if (cpTimer) clearInterval(cpTimer);
      if (sessionTimer) clearInterval(sessionTimer);
      if (monitor) monitor.stop();
      // Final session snapshot on shutdown (best-effort; never blocks daemon stop).
      if (session) {
        try { await runSessionSnapshot("shutdown"); } catch { /* ignore */ }
      }
      try { await ingress.close(); } catch { /* ignore */ }
      await runCp("shutdown");
      // Never exit while the daemon child may still be alive: await the
      // supervisor's confirmed stop, and report unconfirmed exit as failure.
      const stopped = await sup.stop();
      process.exit(stopped.ok ? 0 : 1);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    setInterval(() => {}, 1 << 30);
    return;
  }

  // Final-boundary redaction: argv- and error-derived strings reach stdout
  // (operator logs/paste) only after secret-shape redaction.
  fail(3, { ok: false, reason: `unknown command: ${redactSecrets(cmd)}` });
}

main().catch((e) => fail(1, { ok: false, reason: redactSecrets(String(e?.message ?? e)) }));
