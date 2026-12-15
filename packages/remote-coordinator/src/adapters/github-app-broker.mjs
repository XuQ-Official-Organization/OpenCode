// GitHub App credential broker (WS-10) — real exchange layer behind the
// broker.mjs approval policy. Mints a short-lived GitHub App JWT (RS256,
// 9-minute expiry per GitHub limits) and exchanges it for an installation
// token scoped to the approved repositories/permissions.
// Evidence: LEVEL 2 — JWT signing is real cryptography (tests verify the
// signature against the public key); the HTTP exchange is unit-tested with
// an injected fetch. LEVEL 3 requires the user's GitHub App + private key
// (never committed; injected via secret store) — G3-gated. Tokens are
// returned to the caller only and must never be logged (see redactSecrets).

import { createSign, createVerify } from "node:crypto";
import { validateTokenRequest, approvalFromRecord, resolveTokenPermissions } from "../broker.mjs";
import { redactSecrets } from "../redact.mjs";
import { classifyFailure } from "../monitor.mjs";

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const MAX_EXCHANGE_BODY_BYTES = 1_048_576;

export class BrokerError extends Error {
  constructor(message, { kind, status, cause } = {}) {
    super(message);
    this.name = "BrokerError";
    this.kind = kind;
    this.status = status ?? null;
    if (cause) this.cause = cause;
  }
}

/** Build + sign a GitHub App JWT (RS256). privateKey: PEM string/KeyObject. */
export function createAppJwt({ appId, privateKey, now = Date.now(), expiresInSec = 540 }) {
  const appIdOk = (typeof appId === "string" && /^[1-9]\d*$/.test(appId))
    || (typeof appId === "number" && Number.isSafeInteger(appId) && appId > 0);
  if (!appIdOk) throw new TypeError("appId must be a positive integer (number or decimal string)");
  if (!privateKey) throw new TypeError("privateKey required (inject via secret store)");
  if (!Number.isFinite(now) || now < 0) throw new TypeError("now must be a finite non-negative timestamp (ms)");
  if (!Number.isInteger(expiresInSec) || expiresInSec <= 0 || expiresInSec > 600) {
    throw new TypeError("GitHub App JWT expiry must be an integer within 1..600s");
  }
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const iat = Math.floor(now / 1000);
  const payload = b64url(JSON.stringify({ iat, exp: iat + expiresInSec, iss: String(appId) }));
  const signingInput = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(privateKey);
  return { jwt: `${signingInput}.${b64url(signature)}`, iat, exp: iat + expiresInSec };
}

/** Verify a JWT's RS256 signature (used by tests/audit; GitHub verifies server-side). */
export function verifyAppJwt(jwt, publicKey) {
  const parts = String(jwt).split(".");
  if (parts.length !== 3) return false;
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  return verifier.verify(publicKey, Buffer.from(parts[2], "base64url"));
}

export function createGitHubAppBroker({
  appId,
  privateKey,
  ledger,
  fetchImpl = fetch,
  apiBase = "https://api.github.com",
  timeoutMs = 15_000,
  nowFn = Date.now,
} = {}) {
  if (!appId) throw new TypeError("appId required");
  if (!privateKey) throw new TypeError("privateKey required (inject via secret store; never commit)");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError("broker timeoutMs must be a positive number");
  let parsedApiBase;
  try { parsedApiBase = new URL(apiBase); } catch { throw new TypeError("broker apiBase must be a valid URL"); }
  const isLoopbackApiBase = ["localhost", "127.0.0.1", "::1"].includes(parsedApiBase.hostname);
  if (parsedApiBase.protocol !== "https:" && !isLoopbackApiBase) throw new TypeError("broker apiBase must use HTTPS (JWT must not traverse plaintext)");
  // Audit 6.2: authorization is read from the server-side ledger and consumed
  // atomically there. Caller-supplied approval/scope/consumed booleans are
  // never accepted as proof.
  if (!ledger || typeof ledger.getApproval !== "function" || typeof ledger.consumeApproval !== "function") {
    throw new TypeError("broker requires a ledger with getApproval/consumeApproval (server-side approval store)");
  }

  return {
    id: "github-app-broker",
    providerId: "github",
    capabilities: ["health"], // token exchange itself is broker-internal, not a generic adapter op

    /**
     * Exchange JWT for a scoped installation token.
     * Takes only { approvalId, request } from the caller; the approval record
     * and its scope binding come from the ledger. Consumption is atomic and
     * happens BEFORE the network exchange (fail-closed: a failed exchange
     * burns the approval rather than allowing replay). Denials throw
     * BrokerError(AUTH) without touching the network. Supports both sync
     * SQLite Ledger and async D1Ledger.
     */
    async mintInstallationToken({ installationId, permissions = {}, repositoryIds, approvalId, request }) {
      if (!approvalId) throw new BrokerError("broker policy denied token mint: missing-approval-id", { kind: "AUTH" });
      const now = nowFn();
      const record = await ledger.getApproval(approvalId);
      const { approval, scope, consumed } = approvalFromRecord(record);
      const verdict = validateTokenRequest({ approval, scope, request, now, consumed });
      if (!verdict.allowed) {
        throw new BrokerError(`broker policy denied token mint: ${verdict.reason}`, { kind: "AUTH" });
      }
      // Repository binding is server-derived from the approved ledger scope.
      // A caller-supplied repositoryIds list is honored only when it exactly
      // matches that scope; anything else is refused before consumption.
      if (repositoryIds != null && !(Array.isArray(repositoryIds) && repositoryIds.length === 1 && repositoryIds[0] === scope.repositoryId)) {
        throw new BrokerError("broker policy denied token mint: repository-ids-mismatch", { kind: "AUTH" });
      }
      // Permissions are server-derived by approved operation. A caller may
      // narrow them, but any excess/unknown permission is denied BEFORE
      // consumption so a caller mistake does not burn the approval.
      const permissionVerdict = resolveTokenPermissions(request.operation, permissions);
      if (!permissionVerdict.ok) {
        throw new BrokerError(`broker policy denied token mint: ${permissionVerdict.reason}`, { kind: "AUTH" });
      }
      if (!installationId) throw new TypeError("installationId required");
      // Prove local signing works before consuming the one-time approval.
      const { jwt } = createAppJwt({ appId, privateKey, now: nowFn() });
      const used = await ledger.consumeApproval(approvalId, now);
      if (!used?.ok) {
        throw new BrokerError("broker policy denied token mint: approval-already-consumed", { kind: "AUTH" });
      }
      const effectivePermissions = permissionVerdict.permissions;
      const body = { permissions: effectivePermissions, repository_ids: [scope.repositoryId] };

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(`${String(apiBase).replace(/\/$/, "")}/app/installations/${installationId}/access_tokens`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${jwt}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "xuqr-opencode-coordinator",
          },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        // Redact message AND retained cause (the JWT rides in the
        // Authorization header of this request; a raw cause would re-leak).
        const cleanMsg = redactSecrets(String(e?.message ?? e));
        throw new BrokerError(`GitHub token exchange network error: ${cleanMsg}`, {
          kind: e?.name === "AbortError" ? "NETWORK" : classifyFailure(e),
          cause: Object.assign(new Error(cleanMsg), { name: e?.name ?? "Error" }),
        });
      }
      // Bounded response read (timeout still armed): a token response is
      // small JSON by contract; anything past the cap is refused, never
      // buffered whole into memory.
      let data = null;
      try {
        let text = null;
        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const chunks = [];
          let total = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_EXCHANGE_BODY_BYTES) {
              try { await reader.cancel(); } catch { /* ignore */ }
              throw new BrokerError("broker policy denied token mint: exchange-response-too-large", { kind: "NETWORK", status: res.status });
            }
            chunks.push(Buffer.from(value));
          }
          text = Buffer.concat(chunks).toString("utf8");
        } else if (typeof res.text === "function") {
          text = await res.text().catch(() => null);
          if (typeof text === "string" && text.length > MAX_EXCHANGE_BODY_BYTES) {
            throw new BrokerError("broker policy denied token mint: exchange-response-too-large", { kind: "NETWORK", status: res.status });
          }
        } else if (typeof res.json === "function") {
          data = await res.json().catch(() => null);
        }
        if (typeof text === "string") {
          try { data = JSON.parse(text); } catch { data = null; }
        }
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok || !data?.token) {
        const msg = redactSecrets(data?.message ?? `GitHub token exchange failed: HTTP ${res.status}`);
        throw new BrokerError(msg, { kind: classifyFailure(new Error(msg)), status: res.status });
      }
      // Caller-held secret: return token + metadata; callers must not log token.
      return {
        token: data.token,
        expiresAt: data.expires_at ?? null,
        permissions: data.permissions ?? effectivePermissions,
        repositorySelection: data.repository_selection ?? null,
        installationId,
      };
    },
  };
}
