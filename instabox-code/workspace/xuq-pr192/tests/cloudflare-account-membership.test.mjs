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
  const source = await readFile(new URL("../src/cloudflare-account-membership.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return __importCompiledModule("cloudflare-account-membership", instance, compiled);
};
const env = {
  CLOUDFLARE_ACCOUNT_ID: "f21caef01c1871c0b0212b04a58a0cc0",
  CLOUDFLARE_MEMBERSHIP_API_TOKEN: "least-privilege-test-token"
};
const member = (email, suffix, status = "accepted") => ({
  id: suffix.repeat(32).slice(0, 32),
  email,
  status,
  user: { id: (suffix === "a" ? "1" : "2").repeat(32), email }
});

test("Cloudflare account membership lookup paginates and matches accepted membership by normalized email", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const page = Number(url.searchParams.get("page"));
    const results = page === 1
      ? Array.from({ length: 50 }, (_, index) => member("other" + index + "@example.com", "a"))
      : [member(" OWNER@EXAMPLE.COM ", "b")];
    return new Response(JSON.stringify({
      success: true,
      result: results,
      result_info: { total_count: 51, page, per_page: 50 }
    }), { status: 200 });
  };
  try {
    const result = await service.verifyCloudflareAccountMembership(env, " owner@example.com ");
    assert.equal(result.status, "active");
    if (result.status === "active") {
      assert.equal(result.member.membershipId, "b".repeat(32));
      assert.equal(result.member.userId, "2".repeat(32));
    }
    assert.deepEqual(calls.map(({ url }) => url.searchParams.get("page")), ["1", "2"]);
    assert.ok(calls.every(({ url, init }) =>
      url.pathname === "/client/v4/accounts/" + env.CLOUDFLARE_ACCOUNT_ID + "/members" &&
      url.searchParams.get("status") === "accepted" &&
      url.searchParams.get("per_page") === "50" &&
      init.headers.Authorization === "Bearer " + env.CLOUDFLARE_MEMBERSHIP_API_TOKEN &&
      init.signal instanceof AbortSignal
    ));
  } finally { globalThis.fetch = previousFetch; }
});

test("pending, rejected, and unrelated account members do not authorize the identity", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    result: [
      member("member@example.com", "a", "pending"),
      member("someone-else@example.com", "b", "accepted")
    ],
    result_info: { total_count: 2, page: 1, per_page: 50 }
  }), { status: 200 });
  try {
    assert.deepEqual(await service.verifyCloudflareAccountMembership(env, "member@example.com"), { status: "not_member" });
  } finally { globalThis.fetch = previousFetch; }
});

test("missing credentials, invalid account IDs, HTTP failures and malformed pagination fail closed", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => { fetchCount += 1; return new Response("{}", { status: 200 }); };
  try {
    assert.deepEqual(await service.verifyCloudflareAccountMembership({}, "member@example.com"), { status: "unavailable" });
    assert.deepEqual(await service.verifyCloudflareAccountMembership({ ...env, CLOUDFLARE_ACCOUNT_ID: "bad" }, "member@example.com"), { status: "unavailable" });
    assert.equal(fetchCount, 0);
    assert.deepEqual(await service.verifyCloudflareAccountMembership(env, "member@example.com"), { status: "unavailable" });
    assert.equal(fetchCount, 1);
  } finally { globalThis.fetch = previousFetch; }
});

test("ambiguous duplicate account membership records fail closed", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    result: [member("member@example.com", "a"), member("member@example.com", "b")],
    result_info: { total_count: 2, page: 1, per_page: 50 }
  }), { status: 200 });
  try {
    assert.deepEqual(await service.verifyCloudflareAccountMembership(env, "member@example.com"), { status: "unavailable" });
  } finally { globalThis.fetch = previousFetch; }
});
test("conflicting Cloudflare membership and account-user email claims fail closed", async () => {
  const service = await load();
  const previousFetch = globalThis.fetch;
  const row = member("member@example.com", "a");
  row.user.email = "different@example.com";
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    result: [row],
    result_info: { total_count: 1, page: 1, per_page: 50 }
  }), { status: 200 });
  try {
    assert.deepEqual(await service.verifyCloudflareAccountMembership(env, "member@example.com"), { status: "unavailable" });
  } finally { globalThis.fetch = previousFetch; }
});
