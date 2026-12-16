// Process supervision for the local console (§10): spawns scripts/ui.mjs,
// health-polls /api/health, and restarts the child with exponential backoff
// (deterministic, capped) when it exits. Best-effort local profile only —
// this makes NO 24/7 availability claim; production hosting needs its own
// terms/supervision and separate approval.
// Usage: node scripts/supervise.mjs [port] [dbPath]
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function backoffMs(attempt, base = 1000, cap = 30000) {
  const a = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(cap, base * 2 ** a);
}

const here = dirname(fileURLToPath(import.meta.url));
const uiScript = join(here, "ui.mjs");

export function supervise({ port = 8787, dbPath, spawnFn = spawn, fetchFn = fetch, log = console.log, pollMs = 1500 } = {}) {
  let child = null, stopped = false, attempt = 0, poller = null;
  const healthUrl = `http://127.0.0.1:${port}/api/health`;
  async function poll() {
    if (stopped) return;
    try {
      const r = await fetchFn(healthUrl, { signal: AbortSignal.timeout(3000) });
      log(`[supervisor] health ${r.status} at ${new Date().toISOString()}`);
    } catch { /* child down/starting; exit handler drives restart */ }
  }
  function start() {
    if (stopped) return;
    log(`[supervisor] starting ui.mjs port=${port} db=${dbPath ?? "(default)"} attempt=${attempt}`);
    child = spawnFn(process.execPath, [uiScript, String(port), ...(dbPath ? [dbPath] : [])], { stdio: "inherit", env: process.env });
    poller = setInterval(poll, pollMs);
    poller.unref?.();
    child.on("exit", (code, signal) => {
      clearInterval(poller);
      if (stopped) return;
      const wait = backoffMs(attempt++);
      log(`[supervisor] child exited code=${code} signal=${signal}; restart in ${wait}ms`);
      setTimeout(start, wait).unref?.();
    });
  }
  start();
  return {
    stop() {
      stopped = true;
      clearInterval(poller);
      try { child?.kill("SIGTERM"); } catch {}
    },
    childPid: () => child?.pid ?? null,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.argv[2] ?? process.env.IOAIS_UI_PORT ?? 8787);
  const dbPath = process.argv[3] ?? process.env.IOAIS_DB ?? undefined;
  const sup = supervise({ port, dbPath });
  const shutdown = () => { sup.stop(); setTimeout(() => process.exit(0), 300).unref?.(); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
