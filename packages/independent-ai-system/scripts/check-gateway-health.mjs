// Gateway mesh health check (Track A hardening, 2026-12-21).
// Usage: node scripts/check-gateway-health.mjs [healthUrl]
// Env: IOAIS_GATEWAY_HEALTH_URL overrides the default loopback URL.
// Exit codes: 0 = full_mesh, 2 = degraded (up, but not all legs open),
//             1 = unreachable or status !== "ok".
// Read-only: hits GET /health only; never dispatches, never touches keys.

const url = process.argv[2] ?? process.env.IOAIS_GATEWAY_HEALTH_URL ?? "http://127.0.0.1:8790/health";

let res;
try {
  res = await fetch(url, { signal: AbortSignal.timeout(5000) });
} catch (e) {
  console.error(`DOWN  ${url}  (${e.cause?.code ?? e.name}: ${e.message})`);
  process.exit(1);
}

let body;
try {
  body = await res.json();
} catch {
  console.error(`BADJSON  ${url}  HTTP ${res.status}`);
  process.exit(1);
}

const mesh = body.mesh ?? {};
const circuits = mesh.circuits ?? {};
const circuitStr = Object.entries(circuits).map(([p, s]) => `${p}=${s}`).join(" ");
console.log(`status=${body.status} streaming=${body.streaming} providers=${mesh.providers ?? "?"} openLegs=${mesh.openLegs ?? "?"} degradation=${mesh.degradation ?? "unknown"} circuits[${circuitStr}]`);

if (body.status !== "ok") process.exit(1);
process.exit(mesh.degradation === "full_mesh" ? 0 : 2);
