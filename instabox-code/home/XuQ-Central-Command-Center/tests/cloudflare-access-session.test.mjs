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
let moduleCounter = 0;
const load = async () => {
  const source = (await readFile(new URL("../src/cloudflare-access-session.ts", import.meta.url), "utf8"))
    .replace('import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";',
      'const verifyCloudflareAccountMembership = async () => globalThis.__cloudflareMembershipVerification ?? ({ status: "unavailable" });');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("cloudflare-access-session", moduleCounter, compiled);
};
const parseCookie = (header, name) => {
  const match = new RegExp("(?:^|[,;]\\s*)" + name + "=([^;,]+)").exec(header ?? "");
  return match?.[1] ?? "";
};
const makeDb = () => {
  const store = { cloudflareSession: null, githubRevoked: false, cloudflareRevoked: false, identityVerificationInvalidated: false, auditEvents: [] };
  const DB = {
    prepare(sql) {
      const statement = {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async run() {
          if (this.sql.includes("INSERT INTO cloudflare_access_sessions")) {
            store.cloudflareSession = {
              session_hash: this.values[0],
              organization_id: this.values[1],
              actor_subject: this.values[2],
              identity_subject: this.values[2],
              expires_at: this.values[3],
              authenticated_email: this.values[4] ?? null,
              role: "operator",
              membership_status: "active",
              identity_status: "active",
              identity_verified_at: new Date().toISOString(),
              organization_status: "active",
              revoked_at: null
            };
          } else if (this.sql.includes("UPDATE cloudflare_access_sessions")) {
            store.cloudflareRevoked = true;
          } else if (this.sql.includes("UPDATE organization_sessions")) {
            store.githubRevoked = true;
          }
          return { meta: { changes: 1 } };
        },
        async first() {
          if (this.sql.includes("SELECT s.organization_id")) {
            if (this.sql.includes("e.subject_id = s.actor_subject") &&
                store.cloudflareSession?.identity_subject !== store.cloudflareSession?.actor_subject) return null;
            return store.cloudflareSession;
          }
          return null;
        }
      };
      return statement;
    },
    async batch(statements) {
      for (const statement of statements) {
        if (statement.sql.includes("UPDATE cloudflare_access_sessions")) store.cloudflareRevoked = true;
        if (statement.sql.includes("INSERT INTO organization_audit_events")) store.auditEvents.push(statement.values);
        if (statement.sql.includes("UPDATE organization_external_identities") && statement.sql.includes("datetime")) store.identityVerificationInvalidated = true;
      }
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  return { env: { DB }, store };
};

test("Cloudflare Access proof is exchanged for a short-lived HttpOnly session", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const response = await service.createCloudflareAccessSession(env, {
    workspaceId: "xuq-central-command-center",
    actorSubject: "cloudflare-subject-1",
    provider: "cloudflare_access",
    role: "operator",
    email: " Member@Example.com "
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), APP_ORIGIN + "/");
  const cookie = response.headers.get("Set-Cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.ok(parseCookie(cookie, "xuq_cloudflare_session").length >= 40);
  assert.equal(store.cloudflareSession.organization_id, "xuq-central-command-center");
  assert.equal(store.cloudflareSession.actor_subject, "cloudflare-subject-1");
  assert.equal(store.cloudflareSession.authenticated_email, "member@example.com");
});

test("Cloudflare session resolves the live organization membership role and rejects revoked access", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const created = await service.createCloudflareAccessSession(env, {
    workspaceId: "xuq-central-command-center",
    actorSubject: "cloudflare-subject-1",
    provider: "cloudflare_access",
    role: "operator",
    email: "member@example.com"
  });
  const sessionId = parseCookie(created.headers.get("Set-Cookie"), "xuq_cloudflare_session");
  const request = new Request(APP_ORIGIN + "/api/projects", {
    headers: { Cookie: "xuq_cloudflare_session=" + sessionId }
  });
  const identity = await service.authenticateCloudflareAccessSession(request, env);
  assert.deepEqual(identity, {
    workspaceId: "xuq-central-command-center",
    actorSubject: "cloudflare-subject-1",
    provider: "cloudflare_access",
    role: "operator",
    email: "member@example.com"
  });
  store.cloudflareSession.membership_status = "suspended";
  assert.equal(await service.authenticateCloudflareAccessSession(request, env), null);
});

test("Cloudflare session rejects a provider-subject mapping that points to another actor", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const created = await service.createCloudflareAccessSession(env, {
    workspaceId: "xuq-central-command-center",
    actorSubject: "cloudflare-subject-1",
    provider: "cloudflare_access",
    role: "operator",
    email: "member@example.com"
  });
  const sessionId = parseCookie(created.headers.get("Set-Cookie"), "xuq_cloudflare_session");
  const request = new Request(APP_ORIGIN + "/api/projects", {
    headers: { Cookie: "xuq_cloudflare_session=" + sessionId }
  });
  store.cloudflareSession.identity_subject = "different-actor";
  assert.equal(await service.authenticateCloudflareAccessSession(request, env), null);
});

test("Cloudflare account-member removal revokes stale sessions and writes an audit event; outages fail closed without revocation", async () => {
  for (const status of ["not_member", "unavailable"]) {
    const { env, store } = makeDb();
    const service = await load();
    const created = await service.createCloudflareAccessSession(env, {
      workspaceId: "xuq-central-command-center", actorSubject: "cloudflare-subject-1",
      provider: "cloudflare_access", role: "viewer", email: "member@example.com"
    });
    const sessionId = parseCookie(created.headers.get("Set-Cookie"), "xuq_cloudflare_session");
    const request = new Request(APP_ORIGIN + "/api/projects", { headers: { Cookie: "xuq_cloudflare_session=" + sessionId } });
    store.cloudflareSession.identity_verified_at = new Date(Date.now() - 120_000).toISOString();
    globalThis.__cloudflareMembershipVerification = { status };
    try {
      assert.equal(await service.authenticateCloudflareAccessSession(request, env), null);
      assert.equal(store.cloudflareRevoked, status === "not_member");
      assert.equal(store.auditEvents.length, status === "not_member" ? 1 : 0);
      assert.equal(store.identityVerificationInvalidated, status === "not_member");
    } finally {
      delete globalThis.__cloudflareMembershipVerification;
    }
  }
});

test("same-origin logout revokes both provider sessions and clears both cookies", async () => {
  const service = await load();
  const { env, store } = makeDb();
  const request = new Request(APP_ORIGIN + "/auth/logout", {
    method: "POST",
    headers: {
      Origin: APP_ORIGIN,
      Cookie: "xuq_cloudflare_session=" + "a".repeat(43) + "; xuq_session=" + "b".repeat(43)
    }
  });
  const response = await service.handleWorkspaceLogout(request, env);
  assert.equal(response.status, 303);
  assert.equal(store.cloudflareRevoked, true);
  assert.equal(store.githubRevoked, true);
  assert.match(response.headers.get("Set-Cookie"), /xuq_cloudflare_session=; Path=\/; Max-Age=0/);
  assert.match(response.headers.get("Set-Cookie"), /xuq_session=; Path=\/; Max-Age=0/);
});
