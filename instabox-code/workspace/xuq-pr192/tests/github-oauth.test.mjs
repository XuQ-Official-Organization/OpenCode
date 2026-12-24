import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

import { writeFile as __writeTempModule, unlink as __unlinkTempModule } from "node:fs/promises";
import { join as __tempModuleJoin } from "node:path";
import { tmpdir as __tempModuleDir } from "node:os";
import { pathToFileURL as __tempModuleURL } from "node:url";

let __tempModuleSeq = 0;

const __importCompiledModule = async (name, counter, compiled) => {
  const file = __tempModuleJoin(__tempModuleDir(), `xuq-test-${name}-${++__tempModuleSeq}-${process.pid}.mjs`);
  await __writeTempModule(file, compiled, "utf8");
  try {
    return await import(__tempModuleURL(file).href);
  } finally {
    __unlinkTempModule(file).catch(() => {});
  }
};


const APP_ORIGIN = "https://xuq-central-command-center.xuq-official.workers.dev";
const STATE_COOKIE = "xuq_github_oauth_state";
const SESSION_COOKIE = "xuq_session";
let moduleCounter = 0;

const load = async () => {
  const source = (await readFile(new URL("../src/github-oauth.ts", import.meta.url), "utf8"))
    .replace('import { bootstrapXuqOrganization } from "./operations/organization-bootstrap-service";',
      'const bootstrapXuqOrganization = async () => ({ status: "not_authorized" });')
    .replace('import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";',
      'const verifyCloudflareAccountMembership = async () => globalThis.__cloudflareMembershipVerification ?? ({ status: "unavailable" });');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("github-oauth", moduleCounter, compiled);
};

const encryptFixtureToken = async (token, secret) => {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256",
    salt: encoder.encode("xuq-central-command-center-github-oauth-v1"),
    info: encoder.encode("organization-session-token-encryption")
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(token));
  const encode = (bytes) => Buffer.from(bytes).toString("base64url");
  return { ciphertext: encode(new Uint8Array(encrypted)), iv: encode(iv) };
};

const makeDb = ({ organization = null, membership = null, identity = null, session = null, stateConsumed = false } = {}) => {
  const calls = [];
  const store = { organization, membership, identity, session, stateConsumed, state: null, auditEvents: [] };
  const DB = {
    prepare(sql) {
      const statement = {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async run() {
          calls.push({ sql: this.sql, values: this.values });
          if (this.sql.includes("INSERT INTO github_oauth_states")) {
            store.state = { stateHash: this.values[0], verifier: this.values[1] };
          } else if (this.sql.includes("INSERT INTO organizations")) {
            store.organization = { id: this.values[0], status: "active" };
            store.membership = { role: "owner", status: "active", subject_id: this.values[2] };
          } else if (this.sql.includes("INSERT INTO organization_memberships")) {
            store.membership = { role: this.values[2] ?? (this.sql.includes("'operator'") ? "operator" : "owner"), status: "active", subject_id: this.values[1] };
          } else if (this.sql.includes("INSERT INTO organization_external_identities")) {
            if (!store.identity) store.identity = { status: "active", provider_subject_id: this.values[1], subject_id: this.values[2] };
            else store.identity.status = "active";
          } else if (this.sql.includes("INSERT INTO organization_audit_events")) {
            store.auditEvents.push(this.values);
          } else if (this.sql.includes("INSERT INTO organization_sessions")) {
            store.session = {
              organization_id: this.values[1],
              provider_subject_id: this.values[2],
              actor_subject: this.values[3],
              access_token_ciphertext: this.values[4],
              access_token_iv: this.values[5],
              expires_at: this.values[6],
              last_verified_at: new Date().toISOString(),
              identity_status: "active",
              membership_status: "active",
              organization_status: "active"
            };
          } else if (this.sql.includes("UPDATE organization_sessions SET revoked_at")) {
            if (store.session) store.session.revoked_at = "now";
          }
          return { meta: { changes: 1 } };
        },
        async first() {
          calls.push({ sql: this.sql, values: this.values });
          if (this.sql.includes("UPDATE github_oauth_states")) {
            if (!store.state || store.stateConsumed || store.state.stateHash !== this.values[0]) return null;
            store.stateConsumed = true;
            return { code_verifier: store.state.verifier };
          }
          if (this.sql.includes("SELECT id, status FROM organizations")) return store.organization;
          if (this.sql.includes("SELECT role, status FROM organization_memberships")) return store.membership;
          if (this.sql.includes("SELECT subject_id") && this.sql.includes("organization_external_identities")) return store.identity;
          if (this.sql.includes("SELECT e.subject_id AS identity_subject")) {
            return store.identity && store.membership && store.identity.subject_id === this.values[2] ? {
              identity_subject: store.identity.subject_id,
              identity_status: store.identity.status,
              role: store.membership.role,
              membership_status: store.membership.status
            } : null;
          }
          if (this.sql.includes("SELECT e.subject_id, e.status AS identity_status")) {
            return store.identity && store.membership && store.identity.subject_id === this.values[1] ? {
              subject_id: store.identity.subject_id,
              identity_status: store.identity.status,
              role: store.membership.role,
              membership_status: store.membership.status
            } : null;
          }
          if (this.sql.includes("SELECT s.organization_id")) { if (store.session) store.session.membership_role = store.membership?.role ?? null; return store.session; }
          return null;
        }
      };
      return statement;
    }
  };
  return { env: { DB, GITHUB_OAUTH_CLIENT_ID: "Ov23liponwjMJbbRsdBz", GITHUB_OAUTH_CLIENT_SECRET: "test-secret-not-real" }, calls, store };
};

const parseCookie = (header, name) => {
  const match = new RegExp("(?:^|[,;]\\s*)" + name + "=([^;,]+)").exec(header ?? "");
  return match?.[1] ?? "";
};

test("GitHub OAuth start creates one-time state, PKCE S256 challenge, and secure HttpOnly cookie", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const response = await service.handleGitHubOAuthStart(new Request(APP_ORIGIN + "/auth/github/start"), env);
  assert.equal(response.status, 302);
  const authorization = new URL(response.headers.get("Location"));
  assert.equal(authorization.origin, "https://github.com");
  assert.equal(authorization.pathname, "/login/oauth/authorize");
  assert.equal(authorization.searchParams.get("scope"), "read:org user:email");
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.ok(authorization.searchParams.get("code_challenge"));
  assert.ok(store.state?.stateHash);
  const cookie = response.headers.get("Set-Cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.equal(parseCookie(cookie, STATE_COOKIE), authorization.searchParams.get("state"));
});

test("GitHub callback grants a session only to an active organization Owner and encrypts the token at rest", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const start = await service.handleGitHubOAuthStart(new Request(APP_ORIGIN + "/auth/github/start"), env);
  const authorization = new URL(start.headers.get("Location"));
  const state = authorization.searchParams.get("state");
  const previousFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    fetchCalls.push({ url, init });
    if (url === "https://github.com/login/oauth/access_token") {
      return new Response(JSON.stringify({ access_token: "mock-github-token", token_type: "bearer", expires_in: 3600 }), { status: 200 });
    }
    if (url === "https://api.github.com/user") {
      return new Response(JSON.stringify({ id: 12345, login: "verified-owner" }), { status: 200 });
    }
    if (url.endsWith("/user/memberships/orgs/XuQ-Official-Organization")) {
      return new Response(JSON.stringify({ state: "active", role: "admin" }), { status: 200 });
    }
    throw new Error("unexpected_fetch_url");
  };
  try {
    const callback = new Request(APP_ORIGIN + "/auth/github/callback?code=mock-code&state=" + encodeURIComponent(state), {
      headers: { Cookie: STATE_COOKIE + "=" + state }
    });
    const response = await service.handleGitHubOAuthCallback(callback, env);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), APP_ORIGIN + "/cloudflare-auth/session");
    assert.equal(store.organization.id, "xuq-central-command-center");
    assert.equal(store.membership.subject_id, "github:12345");
    assert.equal(store.membership.role, "owner");
    assert.equal(store.identity.provider_subject_id, "12345");
    assert.ok(store.session.access_token_ciphertext);
    assert.notEqual(store.session.access_token_ciphertext, "mock-github-token");
    assert.equal(fetchCalls.length, 3);
    assert.ok(fetchCalls.every(({ init }) => init.signal instanceof AbortSignal), "all GitHub identity and token requests must have bounded abort signals");
    const cookie = response.headers.get("Set-Cookie");
    const sessionId = parseCookie(cookie, SESSION_COOKIE);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Lax/);
    assert.ok(sessionId.length >= 40);
    const auth = await service.authenticateGitHubSession(new Request(APP_ORIGIN + "/api/projects", {
      headers: { Cookie: SESSION_COOKIE + "=" + sessionId }
    }), env);
    assert.deepEqual(auth, {
      workspaceId: "xuq-central-command-center",
      actorSubject: "github:12345",
      provider: "github",
      role: "owner"
    });
    // A still-active but demoted membership must not retain Owner authority.
    store.membership.role = "operator";
    assert.equal(await service.authenticateGitHubSession(new Request(APP_ORIGIN + "/api/projects", {
      headers: { Cookie: SESSION_COOKIE + "=" + sessionId }
    }), env), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("GitHub Owner sign-in cannot reactivate a suspended workspace membership or revoked identity", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") return new Response(JSON.stringify({ access_token: "mock-token", token_type: "bearer" }), { status: 200 });
    if (url === "https://api.github.com/user") return new Response(JSON.stringify({ id: 12345, login: "verified-owner" }), { status: 200 });
    if (url.endsWith("/user/memberships/orgs/XuQ-Official-Organization")) return new Response(JSON.stringify({ state: "active", role: "admin" }), { status: 200 });
    throw new Error("unexpected_fetch_url");
  };
  try {
    const scenarios = [
      {
        name: "suspended membership",
        membership: { role: "owner", status: "suspended", subject_id: "github:12345" },
        identity: { subject_id: "github:12345", status: "active", provider_subject_id: "12345" }
      },
      {
        name: "revoked identity mapping",
        membership: { role: "owner", status: "active", subject_id: "github:12345" },
        identity: { subject_id: "github:12345", status: "revoked", provider_subject_id: "12345" }
      }
    ];
    for (const scenario of scenarios) {
      const { env, store } = makeDb({
        organization: { id: "xuq-central-command-center", status: "active" },
        membership: scenario.membership,
        identity: scenario.identity
      });
      const start = await service.handleGitHubOAuthStart(new Request(APP_ORIGIN + "/auth/github/start"), env);
      const state = new URL(start.headers.get("Location")).searchParams.get("state");
      const response = await service.handleGitHubOAuthCallback(new Request(APP_ORIGIN + "/auth/github/callback?code=x&state=" + state, {
        headers: { Cookie: STATE_COOKIE + "=" + state }
      }), env);
      assert.equal(response.headers.get("Location"), APP_ORIGIN + "/?auth=denied", scenario.name);
      assert.equal(store.session, null, scenario.name + " must not receive a session");
      assert.equal(store.membership.status, scenario.membership.status, scenario.name + " status must be preserved");
      assert.equal(store.identity.status, scenario.identity.status, scenario.name + " identity status must be preserved");
      assert.equal(store.auditEvents.length, 0, scenario.name + " must not write an owner-verification event");
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("GitHub callback denies active organization members who are not Owners", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const start = await service.handleGitHubOAuthStart(new Request(APP_ORIGIN + "/auth/github/start"), env);
  const state = new URL(start.headers.get("Location")).searchParams.get("state");
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") return new Response(JSON.stringify({ access_token: "mock-token", token_type: "bearer" }), { status: 200 });
    if (url === "https://api.github.com/user") return new Response(JSON.stringify({ id: 12345, login: "ordinary-member" }), { status: 200 });
    if (url.endsWith("/user/memberships/orgs/XuQ-Official-Organization")) return new Response(JSON.stringify({ state: "active", role: "member" }), { status: 200 });
    throw new Error("unexpected_fetch_url");
  };
  try {
    const response = await service.handleGitHubOAuthCallback(new Request(APP_ORIGIN + "/auth/github/callback?code=x&state=" + state, {
      headers: { Cookie: STATE_COOKIE + "=" + state }
    }), env);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), APP_ORIGIN + "/?auth=denied");
    assert.equal(store.session, null);
    assert.equal(store.organization, null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("OAuth callback rejects mismatched state and replay before exchanging any code", async () => {
  const service = await load();
  const { env } = makeDb();
  let fetchCount = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCount += 1; throw new Error("must_not_fetch"); };
  try {
    const mismatch = await service.handleGitHubOAuthCallback(new Request(APP_ORIGIN + "/auth/github/callback?code=x&state=wrong", {
      headers: { Cookie: STATE_COOKIE + "=different" }
    }), env);
    assert.equal(mismatch.headers.get("Location"), APP_ORIGIN + "/?auth=invalid_state");
    const expired = await service.handleGitHubOAuthCallback(new Request(APP_ORIGIN + "/auth/github/callback?code=x&state=valid", {
      headers: { Cookie: STATE_COOKIE + "=valid" }
    }), env);
    assert.equal(expired.headers.get("Location"), APP_ORIGIN + "/?auth=expired");
    assert.equal(fetchCount, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("GitHub OAuth fails closed when an existing provider subject is mapped to a different actor", async () => {
  const service = await load();
  const collision = makeDb({
    organization: { id: "xuq-central-command-center", status: "active" },
    identity: { status: "active", provider_subject_id: "12345", subject_id: "github:99999" }
  });
  const start = await service.handleGitHubOAuthStart(new Request(APP_ORIGIN + "/auth/github/start"), collision.env);
  const state = new URL(start.headers.get("Location")).searchParams.get("state");
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") {
      return new Response(JSON.stringify({ access_token: "mock-github-token", token_type: "bearer", expires_in: 3600 }), { status: 200 });
    }
    if (url === "https://api.github.com/user") {
      return new Response(JSON.stringify({ id: 12345, login: "verified-owner" }), { status: 200 });
    }
    if (url.endsWith("/user/memberships/orgs/XuQ-Official-Organization")) {
      return new Response(JSON.stringify({ state: "active", role: "admin" }), { status: 200 });
    }
    throw new Error("Unexpected GitHub request: " + url);
  };
  try {
    const response = await service.handleGitHubOAuthCallback(new Request(
      APP_ORIGIN + "/auth/github/callback?code=mock-code&state=" + encodeURIComponent(state),
      { headers: { Cookie: STATE_COOKIE + "=" + state } }
    ), collision.env);
    assert.equal(response.headers.get("Location"), APP_ORIGIN + "/?auth=denied");
    assert.equal(collision.store.identity.subject_id, "github:99999");
    assert.equal(collision.store.membership, null);
    assert.equal(collision.store.session, null);
    assert.equal(collision.store.auditEvents.length, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Cloudflare Access identities are not auto-enrolled based on a valid JWT or email address", async () => {
  const service = await load();
  for (const email of ["elianssotero11@gmail.com", "xuq.official@gmail.com", "member@example.invalid"]) {
    const fresh = makeDb({ organization: { id: "xuq-central-command-center", status: "active" } });
    const identity = await service.resolveCloudflareAccessWorkspaceIdentity(fresh.env, { sub: "cloudflare-" + email, email });
    assert.equal(identity, null);
    assert.equal(fresh.store.membership, null);
    assert.equal(fresh.store.identity, null);
    assert.equal(fresh.calls.some(({ sql }) => /INSERT INTO organization_memberships|INSERT INTO organization_external_identities/.test(sql)), false);
  }
});

test("Cloudflare Access role is resolved from an existing active identity mapping and membership", async () => {
  const service = await load();
  const fresh = makeDb({
    organization: { id: "xuq-central-command-center", status: "active" },
    identity: { status: "active", provider_subject_id: "cloudflare-subject-1", subject_id: "cloudflare-subject-1", verified_at: new Date().toISOString() },
    membership: { role: "viewer", status: "active", subject_id: "cloudflare-subject-1" }
  });
  const identity = await service.resolveCloudflareAccessWorkspaceIdentity(fresh.env, { sub: "cloudflare-subject-1", email: "member@example.invalid" });
  assert.equal(identity.actorSubject, "cloudflare-subject-1");
  assert.equal(identity.role, "viewer");
  assert.equal(fresh.calls.some(({ sql }) => /INSERT INTO organization_memberships|INSERT INTO organization_external_identities/.test(sql)), false);
});

test("Cloudflare Access rejects suspended memberships and conflicting identity mappings", async () => {
  const service = await load();
  const suspended = makeDb({
    organization: { id: "xuq-central-command-center", status: "active" },
    identity: { status: "active", provider_subject_id: "cloudflare-subject-2", subject_id: "cloudflare-subject-2" },
    membership: { role: "operator", status: "suspended", subject_id: "cloudflare-subject-2" }
  });
  assert.equal(await service.resolveCloudflareAccessWorkspaceIdentity(suspended.env, { sub: "cloudflare-subject-2" }), null);
  const conflict = makeDb({
    organization: { id: "xuq-central-command-center", status: "active" },
    identity: { status: "active", provider_subject_id: "cloudflare-subject-3", subject_id: "different-actor" }
  });
  assert.equal(await service.resolveCloudflareAccessWorkspaceIdentity(conflict.env, { sub: "cloudflare-subject-3" }), null);
});

test("Cloudflare Owner linking requires the same verified primary email across GitHub and Access", async () => {
  const service = await load();
  const calls = [];
  let batches = 0;
  const fixtureToken = "verified-owner-session-token";
  const encrypted = await encryptFixtureToken(fixtureToken, "test-secret-not-real");
  const DB = {
    prepare(sql) {
      return { sql, values: [], bind(...values) { this.values = values; return this; },
        async first() {
          calls.push({ sql: this.sql, values: this.values });
          if (this.sql.includes("FROM organization_sessions")) {
            return { access_token_ciphertext: encrypted.ciphertext, access_token_iv: encrypted.iv };
          }
          if (this.sql.includes("FROM organizations")) return { id: "xuq-central-command-center", status: "active" };
          if (this.sql.includes("SELECT role, status FROM organization_memberships")) {
            return this.values[1] === "github:12345"
              ? { role: "owner", status: "active" }
              : { role: "viewer", status: "active" };
          }
          if (this.sql.includes("SELECT subject_id, status, verified_at")) {
            return { subject_id: "cf-subject-1", status: "active", verified_at: new Date().toISOString() };
          }
          if (this.sql.includes("SELECT e.subject_id, e.status AS identity_status")) {
            return { subject_id: "cf-subject-1", identity_status: "active", role: "viewer", membership_status: "active" };
          }
          return null;
        }
      };
    },
    async batch(statements) {
      batches += 1;
      calls.push(...statements.map(s => ({ sql: s.sql, values: s.values })));
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const access = { sub: "cf-subject-1", email: "Owner@Example.invalid" };
  const github = { workspaceId: "xuq-central-command-center", actorSubject: "github:12345", provider: "github", role: "owner" };
  const previousFetch = globalThis.fetch;
  const emailRequests = [];
  globalThis.fetch = async (input, init = {}) => {
    emailRequests.push({ url: String(input), authorization: new Headers(init.headers).get("Authorization") });
    return new Response(JSON.stringify([
      { email: "owner@example.invalid", primary: true, verified: true },
      { email: "other@example.invalid", primary: false, verified: true }
    ]), { status: 200 });
  };
  try {
    const env = { DB, GITHUB_OAUTH_CLIENT_ID: "test-client-id", GITHUB_OAUTH_CLIENT_SECRET: "test-secret-not-real" };
    const linked = await service.linkCloudflareAccessWorkspaceIdentity(env, access, github);
    assert.equal(linked.role, "viewer", "a GitHub Owner session must not elevate the linked Cloudflare Access identity");
    assert.equal(linked.actorSubject, "cf-subject-1");
    assert.equal(batches, 1);
    const accessMembershipInsert = calls.find(({ sql }) => sql.includes("INSERT INTO organization_memberships"));
    assert.match(accessMembershipInsert.sql, /SELECT \?, \?, 'viewer', 'active'/);
    assert.doesNotMatch(accessMembershipInsert.sql, /SELECT \?, \?, 'owner', 'active'/);
    assert.equal(emailRequests[0].url, "https://api.github.com/user/emails");
    assert.equal(emailRequests[0].authorization, "Bearer " + fixtureToken);

    const mismatched = await service.linkCloudflareAccessWorkspaceIdentity(env, { ...access, email: "different@example.invalid" }, github);
    assert.equal(mismatched, null);
    assert.equal(batches, 1);
    assert.equal(emailRequests.length, 2);

    const denied = await service.linkCloudflareAccessWorkspaceIdentity(env, access, { ...github, role: "administrator" });
    assert.equal(denied, null);
    assert.equal(batches, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
