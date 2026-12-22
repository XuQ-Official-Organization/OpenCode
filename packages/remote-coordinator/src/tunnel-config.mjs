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
 * Edge rate-limit plan (§7 B7): the deployable configuration for distributed
 * enforcement. Two layers, both generated (pure — applying either is a gated
 * G3 live write):
 *  1. Workers `ratelimits` binding (EDGE_RATE_LIMITER) consumed by the
 *     ingress Worker — enforces at the serving edge location per client IP.
 *  2. Zone http_ratelimit ruleset — account-global per-IP enforcement once a
 *     zone exists (health/liveness exempt; auth paths stricter).
 * The Worker's isolate-local Map remains only a bounded fallback when no
 * binding is configured and is never distributed protection.
 */
const RATELIMIT_ENVIRONMENTS = new Set(["staging", "production"]);
/**
 * namespaceId is REQUIRED and caller-supplied: Workers ratelimit namespace
 * ids are account-scoped resources, so this generator must never invent
 * hardcoded ids (a guessed id can collide with an unrelated binding).
 * Callers must verify the id is unused in the target account (and distinct
 * per environment) before generating a deployable plan.
 */
export function buildRateLimitPlan({ environment, namespaceId, globalLimitPerMinute = 120, authLimitPerMinute = 10, periodSeconds = 60 } = {}) {
  const errors = [];
  if (!RATELIMIT_ENVIRONMENTS.has(environment ?? "")) {
    errors.push(`environment must be "staging" or "production" (got ${environment})`);
  }
  if (!Number.isSafeInteger(namespaceId) || namespaceId <= 0) {
    errors.push("namespaceId must be supplied by the caller as a positive integer verified unique in the target account (no hardcoded defaults — collision risk)");
  }
  if (!Number.isInteger(globalLimitPerMinute) || globalLimitPerMinute <= 0) errors.push("globalLimitPerMinute must be a positive integer");
  if (!Number.isInteger(authLimitPerMinute) || authLimitPerMinute <= 0) errors.push("authLimitPerMinute must be a positive integer");
  if (Number.isInteger(globalLimitPerMinute) && Number.isInteger(authLimitPerMinute) && authLimitPerMinute >= globalLimitPerMinute) {
    errors.push("authLimitPerMinute must be stricter (lower) than globalLimitPerMinute");
  }
  if (periodSeconds !== 10 && periodSeconds !== 60) errors.push("periodSeconds must be 10 or 60 (Workers ratelimits binding constraint)");
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    environment,
    gated: true,
    workerBinding: {
      binding: "EDGE_RATE_LIMITER",
      namespace_id: namespaceId,
      simple: { limit: globalLimitPerMinute, period: periodSeconds },
    },
    wranglerToml: [
      "[[ratelimits]]",
      'name = "EDGE_RATE_LIMITER"',
      `namespace_id = "${namespaceId}"`,
      "[ratelimits.simple]",
      `limit = ${globalLimitPerMinute}`,
      `period = ${periodSeconds}`,
    ].join("\n"),
    zoneRuleset: {
      phase: "http_ratelimit",
      name: `opencode-rate-limit-${environment}`,
      rules: [
        {
          action: "allow",
          expression: '(http.request.uri.path == "/healthz" or http.request.uri.path == "/livez")',
          description: "Health/liveness probes exempt",
        },
        {
          action: "block",
          expression: `(http.request.count.by("cf.connecting_ip", 60) > ${authLimitPerMinute} and http.request.uri.path matches "^/api/auth")`,
          description: `Auth endpoints: ${authLimitPerMinute} req/min per IP`,
        },
        {
          action: "block",
          expression: `(http.request.count.by("cf.connecting_ip", 60) > ${globalLimitPerMinute})`,
          description: `Global: ${globalLimitPerMinute} req/min per IP`,
        },
      ],
    },
    notes: [
      "Apply at G3/G6 with explicit approval only; namespace_id was caller-supplied — re-verify uniqueness in the account immediately before deploying and never reuse an id across unrelated bindings/environments.",
      "The binding enforces at the serving edge location; the zone ruleset is the account-global per-IP layer once a zone exists.",
      "Without the binding the Worker falls back to a per-isolate limiter (best-effort backstop, never distributed protection).",
      "Rollback: remove the [[ratelimits]] binding and redeploy the previous Worker version; delete the zone ruleset by its generated name only.",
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
  else if (typeof hostname !== "string" || !HOSTNAME_RE.test(hostname)) errors.push(`invalid hostname: ${hostname} — refusing to generate OpenTunnel plan`);
  if (mysqlDsnEnv != null && (typeof mysqlDsnEnv !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(mysqlDsnEnv))) {
    errors.push("mysqlDsnEnv must be an environment variable NAME only (never a DSN value) — refusing to embed it in a plan");
  }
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
