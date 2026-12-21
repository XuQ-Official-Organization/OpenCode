// Real OpenCode v2.6.4 end-to-end session-data continuity:
//   create session -> stop daemon (simulate provider loss/ephemeral wipe)
//   -> snapshot data+config to authenticated peer -> wipe local dirs
//   -> boot restore from peer -> restart daemon -> same session/messages return.
// This is the test that proves the auto-sync does not restore an empty server.

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import {
  createPeerNodeServer, createHttpPeerTransport,
} from "../src/adapters/peer-node-server.mjs";
import { createPeerNodeStore } from "../src/adapters/backup-peer.mjs";
import {
  snapshotSessionToPeer, restoreSessionFromPeer, defaultRoots,
} from "../src/session-snapshot.mjs";

const REAL_BINARY = process.env.OPENCODE_BINARY_PATH || "/data/tmp/opencode/phase4/opencode";
const BINARY_AVAILABLE = existsSync(REAL_BINARY);

function basicAuth(password, username = "opencode") {
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function startDaemon({ port, password, dataRoot, configRoot, root }) {
  const daemonConfigDir = join(configRoot, "opencode");
  mkdirSync(daemonConfigDir, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(daemonConfigDir, "service.json"),
    JSON.stringify({ hostname: "127.0.0.1", port, password }),
    { mode: 0o600 },
  );
  const child = spawn(REAL_BINARY, [
    "serve", "--hostname", "127.0.0.1", "--port", String(port), "--service",
  ], {
    env: {
      ...process.env,
      HOME: root,
      XDG_DATA_HOME: dataRoot,
      XDG_CONFIG_HOME: configRoot,
      OPENCODE_CONFIG_DIR: daemonConfigDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/info`, {
        signal: AbortSignal.timeout(1000),
        headers: { authorization: basicAuth(password) },
      });
      if (r.ok) return {
        child,
        async stop() {
          child.kill("SIGTERM");
          await new Promise((resolve) => {
            const t = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 5000);
            child.once("exit", () => { clearTimeout(t); resolve(); });
          });
        },
      };
    } catch { /* not ready */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill("SIGKILL");
  throw new Error(`daemon failed to become ready: ${stderr.slice(-500)}`);
}

async function api(port, password, path, options = {}) {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...options,
    headers: { authorization: basicAuth(password), ...(options.headers ?? {}) },
  });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, data: body.data ?? body };
}

async function startPeer() {
  const dir = mkdtempSync(join(tmpdir(), "oc-snap-e2e-peer-"));
  const server = createPeerNodeServer({ directory: dir, token: "e2e-peer_token_0123456789abcdef" });
  const { port } = await server.listen({ port: 0 });
  return {
    server,
    store: createPeerNodeStore({
      transport: createHttpPeerTransport({ baseUrl: `http://127.0.0.1:${port}` }),
      peerId: "peer-e2e",
      authHeader: "Bearer e2e-peer_token_0123456789abcdef",
    }),
    async close() { await server.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

test("session data survives provider loss: peer snapshot -> wipe -> boot restore -> same session", { skip: !BINARY_AVAILABLE && `OpenCode binary not available at ${REAL_BINARY}` }, async (t) => {
  const key = randomBytes(32);
  const root = mkdtempSync(join(tmpdir(), "oc-snap-e2e-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dataRoot = join(root, "data");
  const configRoot = join(root, "config");
  mkdirSync(dataRoot, { recursive: true });
  mkdirSync(configRoot, { recursive: true });
  const password = randomBytes(32).toString("base64url");
  const port = await findAvailablePort();

  const daemonA = await startDaemon({ port, password, dataRoot, configRoot, root });
  t.after(() => daemonA.stop());

  const created = await api(port, password, "/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Persist Across Provider Failure" }),
  });
  assert.equal(created.status, 200, `create session: ${JSON.stringify(created)}`);
  const sessionId = created.data.id;
  assert.ok(typeof sessionId === "string" && sessionId.length > 0);

  const before = await api(port, password, `/api/session/${sessionId}/message`);
  assert.ok(Array.isArray(before.data), "messages should be a list before snapshot");
  // Persist an actual user message (no AI provider needed; the user part is
  // written synchronously, the assistant reply may fail on free limits).
  const prompt = await api(port, password, `/api/session/${sessionId}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "persistence probe" }),
  });
  assert.equal(prompt.status, 200, "prompt should persist the user message");
  await new Promise((r) => setTimeout(r, 500));
  const beforeWithMessages = await api(port, password, `/api/session/${sessionId}/message`);
  assert.ok(beforeWithMessages.data.length > 0, "user message must exist before snapshot");

  await daemonA.stop();

  const peer = await startPeer();
  t.after(() => peer.close());
  const roots = defaultRoots({
    dataDir: join(dataRoot, "opencode"),
    configDir: join(configRoot, "opencode"),
  });
  const snap = await snapshotSessionToPeer({
    roots, store: peer.store, key,
    writerWorkerId: "render-worker", fencingEpoch: 1,
  });
  assert.equal(snap.readBackVerified, true);
  assert.ok(snap.entryCount > 0, "snapshot must contain session/config files");

  // Simulate the ephemeral host losing everything (Render spin-down/redeploy).
  rmSync(join(dataRoot, "opencode"), { recursive: true, force: true });
  rmSync(join(configRoot, "opencode"), { recursive: true, force: true });
  assert.equal(existsSync(join(dataRoot, "opencode", "opencode.db")), false);

  // Boot recovery before starting the standby (fail-closed restore).
  const restored = await restoreSessionFromPeer({ roots, store: peer.store, key });
  assert.equal(restored.action, "restored");
  assert.deepEqual(restored.restoredRoots, ["data", "config"]);

  const daemonB = await startDaemon({ port, password, dataRoot, configRoot, root });
  t.after(() => daemonB.stop());

  const after = await api(port, password, `/api/session/${sessionId}`);
  assert.equal(after.status, 200, "session must exist after restore");
  assert.equal(after.data.id, sessionId);
  assert.equal(after.data.title, "Persist Across Provider Failure");

  const msgs = await api(port, password, `/api/session/${sessionId}/message`);
  assert.ok(Array.isArray(msgs.data), "messages should be a list after restore");
  assert.ok(msgs.data.length > 0, "at least one message must survive restore");
});