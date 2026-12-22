// Ingress/endpoint configuration validation (WS-09). Preparation only:
// validates that a candidate endpoint configuration is secure (HTTPS/WSS,
// authenticated, no public unauthenticated daemon port) and honest about
// independence (two routes on the same host are NOT independent failover).
// No tunnel is started by this module; real ingress is G3-gated.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const HOSTNAME_RE = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

function isValidHostname(name) {
  return typeof name === "string" && name.length > 0 && name === name.trim()
    && (LOOPBACK_HOSTS.has(name) || HOSTNAME_RE.test(name));
}

/**
 * config: { scheme: "https"|"wss"|"http", hostname, port, authRequired: bool,
 *           daemonBind: "loopback"|"public", stableDomain?: string,
 *           tunnelHostId?: string }
 * Returns { ok, errors[], warnings[] }.
 */
export function validateEndpointConfig(config) {
  const errors = [];
  const warnings = [];
  if (!config || typeof config !== "object") return { ok: false, errors: ["config required"], warnings };
  if (config.daemonBind !== "loopback") {
    errors.push("daemon must bind loopback behind the ingress (daemonBind must be explicitly \"loopback\"); public or unspecified bind refused (no unauthenticated :4096 exposure)");
  }
  if (!["https", "wss"].includes(config.scheme)) {
    errors.push(`scheme must be https/wss (got: ${config.scheme ?? "none"}) — plaintext ingress refused`);
  }
  if (config.authRequired !== true) {
    errors.push("authRequired must be true — a tunnel route URL is not authentication");
  }
  if (!config.hostname || typeof config.hostname !== "string") errors.push("hostname required");
  else if (!isValidHostname(config.hostname)) errors.push(`invalid hostname: ${config.hostname} — refusing unsafe endpoint hostname`);
  if (config.port !== undefined && (!Number.isInteger(config.port) || config.port < 1 || config.port > 65_535)) {
    errors.push("port must be an integer within 1..65535 when supplied");
  }
  if (config.stableDomain !== undefined && !isValidHostname(config.stableDomain)) {
    errors.push(`invalid stableDomain: ${config.stableDomain} — refusing unsafe stable domain`);
  }
  if (config.tunnelHostId !== undefined && (typeof config.tunnelHostId !== "string" || config.tunnelHostId.trim() === "")) {
    errors.push("tunnelHostId must be a non-empty string when supplied");
  }
  if (config.stableDomain === undefined) {
    warnings.push("no stable custom domain configured (BLOCKED role 11); tunnel hostname is an interim endpoint only");
  }
  if (config.hostname && LOOPBACK_HOSTS.has(config.hostname) && config.scheme === "https") {
    warnings.push("loopback hostname with https implies a local TLS terminator; remote ingress should terminate at the tunnel and forward to loopback");
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Independence check for route pairs (WS-09): two ingress routes count as
 * independent failover only if their tunnel/host dependencies differ.
 */
const ROUTE_ID_FIELDS = ["tunnelHostId", "computeHostId", "providerId"];

function routeIds(route) {
  const ids = {};
  if (!route || typeof route !== "object") return ids;
  for (const field of ROUTE_ID_FIELDS) {
    const value = route[field];
    if (typeof value === "string" && value.trim() !== "") ids[field] = value.trim();
  }
  return ids;
}

/**
 * Fail-closed: independence requires positive identity evidence on BOTH
 * routes (at least one non-empty id each) and no shared id value in any
 * dimension present on both sides. Missing/malformed evidence => false —
 * never claim failover independence without evidence (cf. areIndependent).
 */
export function routesIndependent(a, b) {
  if (!a || !b || a === b) return false;
  const idsA = routeIds(a);
  const idsB = routeIds(b);
  if (Object.keys(idsA).length === 0 || Object.keys(idsB).length === 0) return false;
  for (const field of ROUTE_ID_FIELDS) {
    if (idsA[field] !== undefined && idsA[field] === idsB[field]) return false;
  }
  return true;
}
