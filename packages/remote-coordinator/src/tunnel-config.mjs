// Tunnel/ingress configuration generation (WS-09, Phase B4 code prep).
// Pure string builders + validation. NOTHING here creates a tunnel, route,
// DNS record, or account — cloudflared/OpenTunnel are run by the user/node
// at G3 with user-owned credentials. Origins must be loopback: the daemon
// never binds publicly, tunnels terminate TLS at the edge.
// Audit 7.4 port discipline: daemon 4096 (loopback) <- authenticated ingress
// 8080 (loopback) <- tunnel. The tunnel targets the INGRESS, never the daemon.

const LOOPBACK_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/.*)?$/;
const HOSTNAME_RE = /^(?:\*\.)?(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const TUNNEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const INGRESS_PORT = 8080;
export const DAEMON_PORT = 4096;
export const DEFAULT_TUNNEL_ORIGIN = `http://127.0.0.1:${INGRESS_PORT}`;

export function buildCloudflaredConfig({ tunnelId, hostname, originUrl = DEFAULT_TUNNEL_ORIGIN, credentialsFile = "/etc/cloudflared/credentials.json" } = {}) {
  const errors = [];
  if (!hostname || typeof hostname !== "string") errors.push("hostname required");
  else if (!HOSTNAME_RE.test(hostname)) errors.push(`invalid hostname: ${hostname} — refusing to interpolate into tunnel YAML`);
  if (tunnelId != null && (typeof tunnelId !== "string" || !TUNNEL_ID_RE.test(tunnelId))) {
    errors.push(`invalid tunnelId: ${tunnelId} — refusing to interpolate into tunnel YAML`);
  }
  if (!credentialsFile || typeof credentialsFile !== "string" || /[\0\r\n]/.test(credentialsFile)) {
    errors.push("credentialsFile must be a single-line path");
  }
  if (!LOOPBACK_ORIGIN.test(originUrl ?? "") || /[\s\0]/.test(originUrl ?? "")) errors.push(`origin must be loopback (got ${originUrl}) — public daemon bind refused`);
  // Refuse direct-to-daemon tunnel targets (auth bypass).
  try {
    const u = new URL(originUrl);
    if (u.port === String(DAEMON_PORT)) errors.push(`tunnel must target the authenticated ingress (:${INGRESS_PORT}), not the daemon (:${DAEMON_PORT}) — direct tunnel to daemon is an auth bypass`);
  } catch { /* loopback error above already recorded */ }
  if (errors.length) return { ok: false, errors };
  const yaml = [
    `tunnel: ${tunnelId ?? "<TUNNEL_ID_FROM_USER_FLOW>"}`,
    `credentials-file: ${credentialsFile}`,
    "ingress:",
    `  - hostname: ${hostname}`,
    `    service: ${originUrl}`,
    "    originRequest:",
    "      noTLSVerify: false",
    "      connectTimeout: 30s",
    "  - service: http_status:404",
    "",
  ].join("\n");
  return {
    ok: true,
    yaml,
    notes: [
      "Run on the node: cloudflared tunnel --config <file> run <tunnelId>",
      "Create remotely (user, G3): cloudflared tunnel route dns <tunnelId> <hostname>",
      `TLS terminates at Cloudflare edge; origin stays loopback plain HTTP on the node (ingress :${INGRESS_PORT} -> daemon :${DAEMON_PORT}).`,
      "Worker/ingress auth still applies — tunnel hostname is not authentication.",
    ],
  };
}

/**
 * DNS record plan (code-side only): the single proxied CNAME a remotely-managed
 * tunnel needs. Pure generator + validation — creating/applying the record is
 * a G3 live write requiring explicit approval. The hostname remains a route,
 * never authentication (ingress auth still applies).
 */
export function buildDnsPlan({ hostname, tunnelId } = {}) {
  const errors = [];
  if (!hostname || typeof hostname !== "string" || !HOSTNAME_RE.test(hostname)) {
    errors.push(`invalid hostname: ${hostname} — refusing to generate DNS plan`);
  }
  if (!tunnelId || typeof tunnelId !== "string" || !TUNNEL_ID_RE.test(tunnelId)) {
    errors.push(`invalid tunnelId: ${tunnelId} — refusing to generate DNS plan`);
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      type: "CNAME",
      name: hostname,
      content: `${tunnelId}.cfargotunnel.com`,
      proxied: true,
      ttl: "auto",
      comment: "OpenCode remote ingress via tunnel (route only — ingress auth required)",
    },
    notes: [
      "Apply at G3 with explicit approval only (e.g. cloudflared tunnel route dns, or the Cloudflare API/Dashboard).",
      "Proxied CNAME to the tunnel endpoint; the DNS name is NOT authentication.",
      "Rollback: delete this exact record (name+type+content) — never touch unrelated records in the zone.",
    ],
  };
}

/**
 * OpenTunnel plan descriptor. Hosted mode = vendor relay dependency (terms
 * verified at G3); self-hosted requires the user's own qualified host +
 * MySQL-compatible DB (env names only — values never embedded).
 */
export function buildOpenTunnelPlan({ mode = "hosted", hostname, mysqlDsnEnv } = {}) {
  const errors = [];
  const warnings = [];
  if (!["hosted", "self-hosted"].includes(mode)) errors.push(`unknown mode: ${mode}`);
  if (!hostname) warnings.push("no hostname yet — tunnel-assigned hostname is interim only (role 11 BLOCKED)");
  if (mode === "self-hosted") {
    if (!mysqlDsnEnv) errors.push("self-hosted OpenTunnel requires a MySQL-compatible DSN supplied via env (name only here)");
    warnings.push("self-hosted relay must run on a qualified G2 host — it is NOT independent infrastructure if co-located with the daemon");
  } else {
    warnings.push("hosted relay = third-party dependency (vendor binary + hosted MySQL); verify terms at G3 before relying on it");
  }
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    plan: {
      mode,
      hostname: hostname ?? null,
      origin: DEFAULT_TUNNEL_ORIGIN,
      auth: "bearer/basic auth at ingress (route URL is not authentication)",
      requirements: mode === "self-hosted"
        ? ["qualified node (G2)", `MySQL-compatible DB via env ${mysqlDsnEnv}`, "blind-TLS relay binary pinned by version+hash"]
        : ["vendor account/terms acceptance by user (G3)", "hostname assignment"],
    },
  };
}
