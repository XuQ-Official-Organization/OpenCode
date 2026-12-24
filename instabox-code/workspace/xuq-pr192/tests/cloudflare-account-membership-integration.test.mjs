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


let instance = 0;
const load = async () => {
  let source = await readFile(new URL("../src/github-oauth.ts", import.meta.url), "utf8");
  source = source
    .replace('import { bootstrapXuqOrganization } from "./operations/organization-bootstrap-service";',
      'const bootstrapXuqOrganization = async () => ({ status: "not_authorized" });')
    .replace('import { verifyCloudflareAccountMembership } from "./cloudflare-account-membership";',
      'const verifyCloudflareAccountMembership = async () => globalThis.__cloudflareMembershipVerification ?? ({ status: "unavailable" });');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("cloudflare-account-membership-integration", instance, compiled);
};

test("accepted Cloudflare account members are provisioned with least-privilege Viewer access", async () => {
  const service = await load();
  const statements = [];
  const DB = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (this.sql.includes("FROM organizations")) return { id: "xuq-central-command-center", status: "active" };
          if (this.sql.includes("organization_external_identities") && this.sql.includes("verified_at")) return null;
          if (this.sql.includes("SELECT role, status FROM organization_memberships")) return null;
          if (this.sql.includes("SELECT e.subject_id, e.status AS identity_status")) {
            return { subject_id: "cf-viewer-1", identity_status: "active", role: "viewer", membership_status: "active" };
          }
          return null;
        }
      };
    },
    async batch(items) {
      statements.push(...items.map((item) => ({ sql: item.sql, values: item.values })));
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  globalThis.__cloudflareMembershipVerification = {
    status: "active",
    member: { membershipId: "a".repeat(32), userId: "b".repeat(32), email: "viewer@example.com" }
  };
  try {
    const identity = await service.resolveCloudflareAccessWorkspaceIdentity(
      { DB, CLOUDFLARE_ACCOUNT_ID: "f21caef01c1871c0b0212b04a58a0cc0", CLOUDFLARE_MEMBERSHIP_API_TOKEN: "test-token" },
      { sub: "cf-viewer-1", email: "viewer@example.com" }
    );
    assert.equal(identity?.role, "viewer");
    assert.equal(identity?.actorSubject, "cf-viewer-1");
    assert.equal(statements.length, 3);
    assert.match(statements[0].sql, /'viewer', 'active'/);
    assert.doesNotMatch(statements[0].sql, /'operator'/);
    assert.match(statements[2].sql, /organization\.membership\.cloudflare_account_member_verified/);
    assert.match(statements[2].values[4], /account_member_id/);
  } finally {
    delete globalThis.__cloudflareMembershipVerification;
  }
});

test("unavailable or non-member Cloudflare verification never provisions a workspace membership", async () => {
  const service = await load();
  for (const status of ["not_member", "unavailable"]) {
    let batches = 0;
    const DB = {
      prepare(sql) {
        return {
          sql, values: [],
          bind(...values) { this.values = values; return this; },
          async first() {
            if (this.sql.includes("FROM organizations")) return { id: "xuq-central-command-center", status: "active" };
            return null;
          }
        };
      },
      async batch() { batches += 1; return []; }
    };
    globalThis.__cloudflareMembershipVerification = { status };
    try {
      const identity = await service.resolveCloudflareAccessWorkspaceIdentity(
        { DB }, { sub: "cf-denied-" + status, email: "denied@example.com" }
      );
      assert.equal(identity, null);
      assert.equal(batches, 0);
    } finally {
      delete globalThis.__cloudflareMembershipVerification;
    }
  }
});

test("invitation acceptance is attempted before default account-member provisioning for an invited user", async () => {
  const worker = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(worker, /let workspaceIdentity = githubIdentity\s*\?\s*await resolveCloudflareAccessWorkspaceIdentity\(env, accessIdentity\)\s*:\s*null/);
  const accept = worker.indexOf("await acceptOrganizationInvitation(env");
  const fallbackProvision = worker.indexOf("if (!workspaceIdentity) workspaceIdentity = await resolveCloudflareAccessWorkspaceIdentity(env, accessIdentity)");
  assert.ok(accept > 0 && fallbackProvision > accept);
});
