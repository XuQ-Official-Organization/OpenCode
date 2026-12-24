import type { AccessIdentity, Env } from "./types";

interface AccessClaims {
  sub?: string;
  email?: string;
  name?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

interface JwkSet {
  keys: Array<JsonWebKey & { kid?: string }>;
}

interface CachedJwkSet {
  domain: string;
  expiresAt: number;
  lastForcedRefreshAt: number;
  value: JwkSet;
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const JWKS_FORCED_REFRESH_COOLDOWN_MS = 30 * 1000;
const ACCESS_JWKS_TIMEOUT_MS = 8_000;
let cachedJwkSet: CachedJwkSet | null = null;

async function loadJwkSet(domain: string, forceRefresh = false): Promise<JwkSet | null> {
  const now = Date.now();
  if (cachedJwkSet?.domain === domain && cachedJwkSet.expiresAt > now) {
    if (!forceRefresh) return cachedJwkSet.value;
    if (now - cachedJwkSet.lastForcedRefreshAt < JWKS_FORCED_REFRESH_COOLDOWN_MS) {
      return cachedJwkSet.value;
    }
  }
  if (forceRefresh && cachedJwkSet?.domain === domain) {
    // Record the attempt before network I/O so failed refreshes are throttled too.
    cachedJwkSet.lastForcedRefreshAt = now;
  }
  const response = await fetch(`https://${domain}/cdn-cgi/access/certs`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(ACCESS_JWKS_TIMEOUT_MS)
  });
  if (!response.ok) return null;
  const value = await response.json() as JwkSet;
  if (!value || !Array.isArray(value.keys)) return null;
  cachedJwkSet = {
    domain, expiresAt: now + JWKS_CACHE_TTL_MS,
    lastForcedRefreshAt: forceRefresh ? now : 0, value
  };
  return value;
}

const decodeBase64Url = (value: string): Uint8Array => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const decodeJson = <T>(value: string): T =>
  JSON.parse(new TextDecoder().decode(decodeBase64Url(value))) as T;

export async function authenticate(request: Request, env: Env): Promise<AccessIdentity | null> {
  const domain = env.ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const audience = env.ACCESS_AUD?.trim();
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!domain || !/^[a-z0-9.-]+$/i.test(domain) || !audience || !token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = decodeJson<{ alg?: string; kid?: string }>(parts[0]!);
    const claims = decodeJson<AccessClaims>(parts[1]!);
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== "RS256" || !header.kid || !claims.sub) return null;
    if (claims.iss !== `https://${domain}`) return null;
    if (!claims.exp || claims.exp <= now || (claims.nbf !== undefined && claims.nbf > now)) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(audience)) return null;

    let jwks = await loadJwkSet(domain);
    if (!jwks) return null;
    let jwk = jwks.keys.find((key) => key.kid === header.kid);
    // Refresh once on an unknown kid so signing-key rotation is not blocked by a warm cache.
    if (!jwk) {
      jwks = await loadJwkSet(domain, true);
      if (!jwks) return null;
      jwk = jwks.keys.find((key) => key.kid === header.kid);
    }
    if (!jwk) return null;
    // Treat the certificate response as untrusted input: accept only RSA verification
    // keys whose optional JWK metadata does not contradict the RS256 verification use.
    if (jwk.kty !== "RSA" || (jwk.use !== undefined && jwk.use !== "sig") ||
        (jwk.alg !== undefined && jwk.alg !== "RS256") ||
        (jwk.key_ops !== undefined && !jwk.key_ops.includes("verify"))) return null;

    const publicKey = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
    const signature = decodeBase64Url(parts[2]!);
    const signatureBuffer = new ArrayBuffer(signature.byteLength);
    new Uint8Array(signatureBuffer).set(signature);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      signatureBuffer,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    if (!valid) return null;
    return {
      sub: claims.sub,
      ...(claims.email ? { email: claims.email } : {}),
      ...(claims.name ? { name: claims.name } : {})
    };
  } catch {
    return null;
  }
}
