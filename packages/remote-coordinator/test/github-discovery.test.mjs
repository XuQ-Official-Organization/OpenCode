// GitHub discovery tests (WS-03): installation list/get + installation
// repositories via the broker's read-only discovery methods, exercised
// with injected fetch doubles returning realistic GitHub REST shapes.
// LEVEL 2 — no live API call is made (G3-gated App key).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createGitHubAppBroker, BrokerError } from "../src/adapters/github-app-broker.mjs";
import { Ledger } from "../src/ledger.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const T = 1_700_000_700_000;
const INST_TOKEN = "ghs_installation_secret_token";

function ledgerStub() {
  // Discovery never touches the ledger; mint-path tests use a real one.
  return new Ledger(":memory:");
}

function brokerWith(fetchImpl) {
  return createGitHubAppBroker({ appId: "12345", privateKey: privatePem, ledger: ledgerStub(), fetchImpl, nowFn: () => T });
}

const jsonRes = (body, { status = 200, headers = {} } = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", ...headers },
});

const installationRaw = (id, login = "acme") => ({
  id,
  account: { login, type: "Organization", id: 9000 + id },
  repository_selection: "selected",
  suspended_at: null,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-02-01T00:00:00Z",
  access_tokens_url: "https://api.github.com/installations/" + id + "/access_tokens",
  repositories_url: "https://api.github.com/installation/repositories",
  html_url: "https://github.com/apps/test",
  app_slug: "should-not-leak",
  permissions: { contents: "read" },
});

test("listInstallations: JWT auth header, projection excludes raw credential-bearing fields", async () => {
  const seen = [];
  const broker = brokerWith(async (url, init) => {
    seen.push({ url: String(url), init });
    return jsonRes([installationRaw(1), installationRaw(2, "octo")]);
  });
  const out = await broker.listInstallations();
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /\/app\/installations\?per_page=30&page=1$/);
  assert.match(seen[0].init.headers.Authorization, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    id: 1, accountLogin: "acme", accountType: "Organization",
    repositorySelection: "selected", suspendedAt: null,
    createdAt: "2024-01-01T00:00:00Z", updatedAt: "2024-02-01T00:00:00Z",
  });
  assert.ok(!JSON.stringify(out).includes("should-not-leak"));
  assert.ok(!JSON.stringify(out).includes("access_tokens_url"));
});

test("listInstallations follows Link rel=next within maxPages and dedupes by id", async () => {
  let calls = 0;
  const broker = brokerWith(async (url) => {
    calls++;
    if (calls === 1) {
      return jsonRes([installationRaw(1), installationRaw(2)], {
        headers: { link: '<https://api.github.com/app/installations?per_page=2&page=2>; rel="next", <https://api.github.com/app/installations?per_page=2&page=2>; rel="last"' },
      });
    }
    return jsonRes([installationRaw(2), installationRaw(3)]);
  });
  const out = await broker.listInstallations({ perPage: 2, maxPages: 5 });
  assert.equal(calls, 2);
  assert.deepEqual(out.map((i) => i.id), [1, 2, 3]);
});

test("listInstallations respects maxPages cap", async () => {
  let calls = 0;
  const broker = brokerWith(async () => {
    calls++;
    return jsonRes([installationRaw(calls)], {
      headers: { link: `<https://api.github.com/app/installations?page=${calls + 1}>; rel="next"` },
    });
  });
  const out = await broker.listInstallations({ maxPages: 2 });
  assert.equal(calls, 2);
  assert.equal(out.length, 2);
});

test("getInstallation projects one record; invalid ids refused pre-network", async () => {
  const broker = brokerWith(async (url) => {
    assert.match(String(url), /\/app\/installations\/42$/);
    return jsonRes(installationRaw(42, "acme-inc"));
  });
  const one = await broker.getInstallation({ installationId: 42 });
  assert.equal(one.id, 42);
  assert.equal(one.accountLogin, "acme-inc");
  for (const bad of [0, -1, 1.5, "42", Number.NaN, null]) {
    await assert.rejects(() => broker.getInstallation({ installationId: bad }), TypeError);
  }
});

test("malformed discovery payloads fail closed (non-array, bad record id)", async () => {
  const notArray = brokerWith(async () => jsonRes({ message: "nope" }));
  await assert.rejects(() => notArray.listInstallations(), (e) => e instanceof BrokerError);
  const badRecord = brokerWith(async () => jsonRes([{ id: "x", account: { login: "a" } }]));
  await assert.rejects(() => badRecord.listInstallations(), /malformed installation/);
  const badRepo = brokerWith(async () => jsonRes({ total_count: 1, repositories: [{ id: 5 }] }));
  await assert.rejects(() => badRepo.listInstallationRepositories({ installationToken: INST_TOKEN }), /malformed repository/);
});

test("listInstallationRepositories with installation token: auth passthrough, projection, totals", async () => {
  const seen = [];
  const broker = brokerWith(async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.Authorization });
    return jsonRes({
      total_count: 2,
      repository_selection: "selected",
      repositories: [
        { id: 101, full_name: "acme/widgets", private: true, default_branch: "main", owner: { login: "acme" }, description: "secret-ish desc", html_url: "https://github.com/acme/widgets" },
        { id: 102, full_name: "acme/gadgets", private: false, default_branch: "develop", owner: { login: "acme" } },
      ],
    });
  });
  const out = await broker.listInstallationRepositories({ installationToken: INST_TOKEN });
  assert.equal(seen[0].auth, `Bearer ${INST_TOKEN}`);
  assert.match(seen[0].url, /\/installation\/repositories\?/);
  assert.equal(out.totalCount, 2);
  assert.equal(out.repositorySelection, "selected");
  assert.deepEqual(out.repositories.map((r) => r.fullName), ["acme/widgets", "acme/gadgets"]);
  assert.equal(out.repositories[0].private, true);
  assert.equal(out.repositories[0].defaultBranch, "main");
  assert.ok(!JSON.stringify(out).includes("secret-ish"));
  assert.ok(!JSON.stringify(out).includes(INST_TOKEN));
});

test("listInstallationRepositories falls back to JWT; empty token refused pre-network", async () => {
  let calls = 0;
  const broker = brokerWith(async (url, init) => {
    calls++;
    assert.match(init.headers.Authorization, /^Bearer [A-Za-z0-9_-]+\./);
    return jsonRes({ total_count: 0, repositories: [] });
  });
  const out = await broker.listInstallationRepositories({});
  assert.deepEqual(out.repositories, []);
  assert.equal(calls, 1);
  await assert.rejects(() => broker.listInstallationRepositories({ installationToken: "" }), TypeError);
  assert.equal(calls, 1);
});

test("discovery HTTP errors are redacted BrokerErrors with status; network errors redact bearer", async () => {
  const failing = brokerWith(async () => jsonRes({ message: `bad credentials Bearer ${INST_TOKEN}` }, { status: 401 }));
  await assert.rejects(() => failing.listInstallations(), (e) => {
    assert.ok(e instanceof BrokerError);
    assert.equal(e.status, 401);
    assert.ok(!e.message.includes(INST_TOKEN), "token must be redacted from errors");
    return true;
  });
  const netFail = brokerWith(async () => { throw new Error(`connect failed token=${INST_TOKEN}`); });
  await assert.rejects(() => netFail.getInstallation({ installationId: 7 }), (e) => {
    assert.ok(e instanceof BrokerError);
    assert.ok(!e.message.includes(INST_TOKEN));
    assert.ok(!String(e.cause?.message ?? "").includes(INST_TOKEN));
    return true;
  });
});

test("page-arg validation fails closed pre-network", async () => {
  let calls = 0;
  const broker = brokerWith(async () => { calls++; return jsonRes([]); });
  await assert.rejects(() => broker.listInstallations({ perPage: 0 }), TypeError);
  await assert.rejects(() => broker.listInstallations({ perPage: 101 }), TypeError);
  await assert.rejects(() => broker.listInstallations({ page: 0 }), TypeError);
  await assert.rejects(() => broker.listInstallations({ maxPages: 99 }), TypeError);
  await assert.rejects(() => broker.listInstallationRepositories({ installationToken: INST_TOKEN, perPage: 1.5 }), TypeError);
  assert.equal(calls, 0);
});

test("oversize discovery response refused (bounded read)", async () => {
  const broker = brokerWith(async () => jsonRes({ pad: "x".repeat(2_000_000) }));
  await assert.rejects(() => broker.listInstallations(), /too large/);
});


test("pagination refuses hostile origin and unexpected same-origin paths", async () => {
  let installCalls = 0;
  const hostileInstall = brokerWith(async () => {
    installCalls++;
    return jsonRes([installationRaw(1)], {
      headers: { link: '<https://attacker.example/steal?token=1>; rel="next"' },
    });
  });
  const installs = await hostileInstall.listInstallations();
  assert.equal(installs.length, 1);
  assert.equal(installCalls, 1, "external Link origin must never be followed");

  let repoCalls = 0;
  const hostileRepo = brokerWith(async () => {
    repoCalls++;
    return jsonRes({ total_count: 0, repositories: [] }, {
      headers: { link: '<https://api.github.com/app/installations/42/access_tokens>; rel="next"' },
    });
  });
  const repos = await hostileRepo.listInstallationRepositories({ installationToken: INST_TOKEN });
  assert.deepEqual(repos.repositories, []);
  assert.equal(repoCalls, 1, "unexpected same-origin path must never be followed");
});
