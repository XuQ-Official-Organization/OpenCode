// Ledger-backed daemon stand-in (LOCAL COMPOSITION ONLY).
// The real OpenCode daemon (pinned Linux build) replaces this at G2/G3 —
// see supervisor.mjs. This handler exists so the composed stack
// (ledger -> snapshot/restore -> TLS ingress -> daemon API) can be
// integration-tested locally with real HTTP/HTTPS/SQLite roundtrips.
// It exposes coordinator state read-mostly; it is NOT the OpenCode API.

import { PINNED_OPENCODE_VERSION } from "./supervisor.mjs";

export function createLedgerBackedDaemonHandler(ledger) {
  return async (req, res) => {
    const url = new URL(req.url, "http://daemon.local");
    try {
      if (req.method === "GET" && url.pathname === "/api/info") {
        const epoch = ledger.getEpoch();
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          service: "ledger-backed-local-daemon",
          pinnedOpenCodeVersion: PINNED_OPENCODE_VERSION,
          fencingEpoch: epoch?.epoch ?? null,
          writer: epoch?.writer_worker_id ?? null,
        }));
      }
      if (req.method === "GET" && url.pathname === "/api/tasks") {
        const rows = ledger.db.prepare(
          "SELECT task_id, operation, state, worker_id, attempt_count FROM tasks ORDER BY created_at, task_id",
        ).all();
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ tasks: rows }));
      }
      const m = url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if (req.method === "GET" && m) {
        const task = ledger.getTask(decodeURIComponent(m[1]));
        if (!task) {
          res.writeHead(404, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: "task_not_found" }));
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ task }));
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not_found" }));
    } catch {
      // Internal error details are never returned to callers (redaction):
      // the client gets a stable code only; diagnostics stay server-side.
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "daemon_error" }));
    }
  };
}
