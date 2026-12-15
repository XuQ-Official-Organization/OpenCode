// Ingress/endpoint configuration validation (WS-09). Preparation only:
// validates that a candidate endpoint configuration is secure (HTTPS/WSS,
// authenticated, no public unauthenticated daemon port) and honest about
// independence (two routes on the same host are NOT independent failover).
// No tunnel is started by this module; real ingress is G3-gated.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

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
  if (config.daemonBind && config.daemonBind !== "loopback") {
    errors.push("daemon must bind loopback behind the ingress; public bind refused (no unauthenticated :4096 exposure)");
  }
  if (!["https", "wss"].includes(config.scheme)) {
    errors.push(`scheme must be https/wss (got: ${config.scheme ?? "none"}) — plaintext ingress refused`);
  }
  if (config.authRequired !== true) {
    errors.push("authRequired must be true — a tunnel route URL is not authentication");
  }
  if (!config.hostname || typeof config.hostname !== "string") errors.push("hostname required");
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
export function routesIndependent(a, b) {
  if (!a || !b) return false;
  if (a.tunnelHostId && b.tunnelHostId && a.tunnelHostId === b.tunnelHostId) return false;
  if (a.computeHostId && b.computeHostId && a.computeHostId === b.computeHostId) return false;
  if (a.providerId && b.providerId && a.providerId === b.providerId) return false;
  return true;
}
