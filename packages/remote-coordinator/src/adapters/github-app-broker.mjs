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
  const githubApiBase = parsedApiBase.origin === "https://api.github.com"
    && parsedApiBase.pathname.replace(/\/$/, "") === "";
  if (!githubApiBase || parsedApiBase.username || parsedApiBase.password
    || parsedApiBase.search || parsedApiBase.hash) {
    throw new TypeError("broker apiBase must be canonical api.github.com endpoint");
  }
  // Audit 6.2: authorization is read from the server-side ledger and consumed
  // atomically there. Caller-supplied approval/scope/consumed booleans are
  // never accepted as proof.
  if (!ledger || typeof ledger.getApproval !== "function" || typeof ledger.consumeApproval !== "function") {
    throw new TypeError("broker requires a ledger with getApproval/consumeApproval (server-side approval store)");
  }

  // ---- Discovery reads (App JWT or installation token, read-only) ----
  // Bounded GET helper shared by the discovery methods below. The mint
  // path above keeps its own inline implementation (consumption-order
  // sensitive); discovery is read-only and needs no approval. Credentials
  // (JWT / installation token) ride only in the Authorization header and
  // are redacted from every error surface.
  async function readBoundedText(res, op) {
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
          throw new BrokerError(`GitHub ${op} response too large`, { kind: "NETWORK", status: res.status });
        }
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    if (typeof res.text === "function") {
      const text = await res.text().catch(() => null);
      if (typeof text === "string" && text.length > MAX_EXCHANGE_BODY_BYTES) {
        throw new BrokerError(`GitHub ${op} response too large`, { kind: "NETWORK", status: res.status });
      }
      return text;
    }
    return null;
  }

  async function appGetJson(pathAndQuery, bearer, op) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${String(apiBase).replace(/\/$/, "")}${pathAndQuery}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "xuqr-opencode-coordinator",
        },
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      const cleanMsg = redactSecrets(String(e?.message ?? e));
      throw new BrokerError(`GitHub ${op} network error: ${cleanMsg}`, {
        kind: e?.name === "AbortError" ? "NETWORK" : classifyFailure(e),
        cause: Object.assign(new Error(cleanMsg), { name: e?.name ?? "Error" }),
      });
    }
    let data = null;
    try {
      const text = await readBoundedText(res, op);
      if (typeof text === "string") { try { data = JSON.parse(text); } catch { data = null; } }
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      const msg = redactSecrets(data?.message ?? `GitHub ${op} failed: HTTP ${res.status}`);
      throw new BrokerError(msg, { kind: classifyFailure(new Error(msg)), status: res.status });
    }
    return { data, headers: res.headers ?? null };
  }

  function appJwt() {
    return createAppJwt({ appId, privateKey, now: nowFn() }).jwt;
  }

  function assertPageArgs(perPage, page, maxPages) {
    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new TypeError("perPage must be an integer 1..100");
    if (!Number.isInteger(page) || page < 1) throw new TypeError("page must be a positive integer");
    if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 20)) {
      throw new TypeError("maxPages must be an integer 1..20");
    }
  }

  function nextLinkUrl(headers) {
    const raw = headers && typeof headers.get === "function" ? headers.get("link") : null;
    if (!raw) return null;
    for (const part of String(raw).split(",")) {
      const m = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
      if (m) return m[1];
    }
    return null;
  }

  function nextApiPath(headers, expectedPathPrefix) {
    const next = nextLinkUrl(headers);
    if (!next) return null;
    let parsed;
    try { parsed = new URL(next, apiBase); } catch { return null; }
    const base = new URL(apiBase);
    if (parsed.origin !== base.origin || parsed.protocol !== "https:"
      || parsed.username || parsed.password || parsed.hash
      || parsed.pathname !== expectedPathPrefix) return null;
    return `${parsed.pathname}${parsed.search}`;
  }

  function projectInstallation(raw) {
    if (!raw || typeof raw !== "object" || !Number.isSafeInteger(raw.id) || raw.id <= 0) {
      throw new BrokerError("GitHub discovery returned a malformed installation record", { kind: "NETWORK" });
    }
    return {
      id: raw.id,
      accountLogin: typeof raw.account?.login === "string" ? raw.account.login : null,
      accountType: typeof raw.account?.type === "string" ? raw.account.type : null,
      repositorySelection: typeof raw.repository_selection === "string" ? raw.repository_selection : null,
      suspendedAt: typeof raw.suspended_at === "string" ? raw.suspended_at : null,
      createdAt: typeof raw.created_at === "string" ? raw.created_at : null,
      updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : null,
    };
  }

  const REPO_PART_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
  const COMMIT_SHA_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

  function assertRepoRef(owner, repo) {
    for (const [label, v] of [["owner", owner], ["repo", repo]]) {
      if (typeof v !== "string" || !REPO_PART_RE.test(v) || v.includes("..")) {
        throw new TypeError(`${label} must be a safe single path segment`);
      }
    }
  }

  function bearerFor(installationToken, op) {
    if (installationToken !== undefined && (typeof installationToken !== "string" || installationToken.length === 0)) {
      throw new TypeError(`${op}: installationToken must be a non-empty string when supplied (inject via secret store)`);
    }
    return installationToken ?? appJwt();
  }

  function projectPullRequest(raw) {
    if (!raw || typeof raw !== "object" || !Number.isSafeInteger(raw.number) || raw.number <= 0) {
      throw new BrokerError("GitHub discovery returned a malformed pull request record", { kind: "NETWORK" });
    }
    const headSha = raw.head?.sha;
    const baseSha = raw.base?.sha;
    if ((headSha !== undefined && headSha !== null && !COMMIT_SHA_RE.test(String(headSha)))
      || (baseSha !== undefined && baseSha !== null && !COMMIT_SHA_RE.test(String(baseSha)))) {
      throw new BrokerError("GitHub discovery returned a pull request with a malformed commit sha", { kind: "NETWORK" });
    }
    // Body is deliberately excluded (unbounded, may carry sensitive text);
    // title is capped for the same reason.
    return {
      number: raw.number,
      title: typeof raw.title === "string" ? raw.title.slice(0, 256) : null,
      state: typeof raw.state === "string" ? raw.state : null,
      draft: raw.draft === true,
      merged: raw.merged === true,
      mergeable: typeof raw.mergeable === "boolean" ? raw.mergeable : null,
      headRef: typeof raw.head?.ref === "string" ? raw.head.ref : null,
      headSha: typeof headSha === "string" ? headSha : null,
      baseRef: typeof raw.base?.ref === "string" ? raw.base.ref : null,
      baseSha: typeof baseSha === "string" ? baseSha : null,
      userLogin: typeof raw.user?.login === "string" ? raw.user.login : null,
    };
  }

  function projectCommit(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.sha !== "string" || !COMMIT_SHA_RE.test(raw.sha)) {
      throw new BrokerError("GitHub discovery returned a malformed commit record", { kind: "NETWORK" });
    }
    const treeSha = raw.commit?.tree?.sha;
    if (treeSha !== undefined && treeSha !== null && !COMMIT_SHA_RE.test(String(treeSha))) {
      throw new BrokerError("GitHub discovery returned a commit with a malformed tree sha", { kind: "NETWORK" });
    }
    const parents = Array.isArray(raw.parents)
      ? raw.parents.map((p) => p?.sha).filter((s) => typeof s === "string" && COMMIT_SHA_RE.test(s))
      : [];
    // Only the subject line is surfaced (capped); full message bodies are not.
    const subject = typeof raw.commit?.message === "string" ? raw.commit.message.split("\n")[0].slice(0, 200) : null;
    return {
      sha: raw.sha,
      treeSha: typeof treeSha === "string" ? treeSha : null,
      subject,
      authorDate: typeof raw.commit?.author?.date === "string" ? raw.commit.author.date : null,
      committerDate: typeof raw.commit?.committer?.date === "string" ? raw.commit.committer.date : null,
      parents,
      verified: raw.commit?.verification?.verified === true,
    };
  }

  function projectRepository(raw) {
    if (!raw || typeof raw !== "object" || !Number.isSafeInteger(raw.id) || raw.id <= 0 || typeof raw.full_name !== "string" || raw.full_name.length === 0) {
      throw new BrokerError("GitHub discovery returned a malformed repository record", { kind: "NETWORK" });
    }
    const [ownerPart, namePart] = raw.full_name.split("/");
    return {
      id: raw.id,
      fullName: raw.full_name,
      ownerLogin: typeof raw.owner?.login === "string" ? raw.owner.login : (ownerPart ?? null),
      name: namePart ?? null,
      private: raw.private === true,
      defaultBranch: typeof raw.default_branch === "string" ? raw.default_branch : null,
    };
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
      if (!Number.isSafeInteger(installationId) || installationId <= 0) {
        throw new TypeError("installationId must be a positive safe integer");
      }
      // Prove local signing works before consuming the one-time approval.
      const { jwt } = createAppJwt({ appId, privateKey, now: nowFn() });
      // Re-read the clock at the atomic consume boundary: signing may cross
      // the approval expiry instant after the initial policy validation.
      const consumeAt = nowFn();
      const used = await ledger.consumeApproval(approvalId, consumeAt);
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

    /**
     * Discovery (read-only, App JWT): list app installations, following
     * `Link: rel="next"` up to maxPages pages. Returns least-exposure
     * projections (no raw API payloads).
     */
    async listInstallations({ perPage = 30, page = 1, maxPages = 5 } = {}) {
      assertPageArgs(perPage, page, maxPages);
      const bearer = appJwt();
      const seenIds = new Set();
      const out = [];
      let params = new URLSearchParams({ per_page: String(perPage), page: String(page) });
      let path = `/app/installations?${params}`;
      for (let fetched = 0; fetched < maxPages; fetched++) {
        const { data, headers } = await appGetJson(path, bearer, "listInstallations");
        if (!Array.isArray(data)) {
          throw new BrokerError("GitHub discovery: installations response is not an array", { kind: "NETWORK" });
        }
        for (const raw of data) {
          const projected = projectInstallation(raw);
          if (!seenIds.has(projected.id)) { seenIds.add(projected.id); out.push(projected); }
        }
        const nextPath = nextApiPath(headers, "/app/installations");
        if (!nextPath) break;
        path = nextPath;
      }
      return out;
    },

    /** Discovery (read-only, App JWT): one installation by id. */
    async getInstallation({ installationId } = {}) {
      if (!Number.isSafeInteger(installationId) || installationId <= 0) {
        throw new TypeError("installationId must be a positive integer");
      }
      const { data } = await appGetJson(`/app/installations/${installationId}`, appJwt(), "getInstallation");
      return projectInstallation(data);
    },

    /**
     * Discovery (read-only): repositories visible to an installation.
     * Uses the caller-held installation token when supplied (never
     * logged), otherwise the App JWT. Follows bounded pagination.
     */
    async listInstallationRepositories({ installationToken, perPage = 30, page = 1, maxPages = 5 } = {}) {
      assertPageArgs(perPage, page, maxPages);
      if (installationToken !== undefined && (typeof installationToken !== "string" || installationToken.length === 0)) {
        throw new TypeError("installationToken must be a non-empty string when supplied (inject via secret store)");
      }
      const bearer = installationToken ?? appJwt();
      const seenIds = new Set();
      const out = [];
      let totalCount = null;
      let repositorySelection = null;
      let path = `/installation/repositories?${new URLSearchParams({ per_page: String(perPage), page: String(page) })}`;
      for (let fetched = 0; fetched < maxPages; fetched++) {
        const { data, headers } = await appGetJson(path, bearer, "listInstallationRepositories");
        if (!data || typeof data !== "object" || !Array.isArray(data.repositories)) {
          throw new BrokerError("GitHub discovery: repositories response is malformed", { kind: "NETWORK" });
        }
        if (Number.isSafeInteger(data.total_count)) totalCount = data.total_count;
        if (typeof data.repository_selection === "string") repositorySelection = data.repository_selection;
        for (const raw of data.repositories) {
          const projected = projectRepository(raw);
          if (!seenIds.has(projected.id)) { seenIds.add(projected.id); out.push(projected); }
        }
        const nextPath = nextApiPath(headers, "/installation/repositories");
        if (!nextPath) break;
        path = nextPath;
      }
      return { repositories: out, totalCount, repositorySelection };
    },

    /**
     * PR/commit inspection reads (repo-scoped). Prefer a caller-held
     * installation token (minted via mintInstallationToken); falls back
     * to the App JWT. All arguments are validated before any network
     * call; responses are least-exposure projections (no PR body).
     */
    async getPullRequest({ owner, repo, number, installationToken } = {}) {
      assertRepoRef(owner, repo);
      if (!Number.isSafeInteger(number) || number <= 0) throw new TypeError("number must be a positive integer");
      const bearer = bearerFor(installationToken, "getPullRequest");
      const { data } = await appGetJson(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`,
        bearer, "getPullRequest",
      );
      return projectPullRequest(data);
    },

    async listPullRequests({ owner, repo, state = "open", perPage = 30, page = 1, installationToken } = {}) {
      assertRepoRef(owner, repo);
      if (!["open", "closed", "all"].includes(state)) throw new TypeError('state must be "open", "closed" or "all"');
      assertPageArgs(perPage, page, undefined);
      const bearer = bearerFor(installationToken, "listPullRequests");
      const qs = new URLSearchParams({ state, per_page: String(perPage), page: String(page) });
      const { data } = await appGetJson(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?${qs}`,
        bearer, "listPullRequests",
      );
      if (!Array.isArray(data)) {
        throw new BrokerError("GitHub discovery: pull request list response is not an array", { kind: "NETWORK" });
      }
      return data.map(projectPullRequest);
    },

    async getCommit({ owner, repo, sha, installationToken } = {}) {
      assertRepoRef(owner, repo);
      if (typeof sha !== "string" || !COMMIT_SHA_RE.test(sha)) {
        throw new TypeError("sha must be 40 or 64 lowercase hex characters");
      }
      const bearer = bearerFor(installationToken, "getCommit");
      const { data } = await appGetJson(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${sha}`,
        bearer, "getCommit",
      );
      return projectCommit(data);
    },
  };
}
