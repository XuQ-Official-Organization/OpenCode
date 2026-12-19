// GitHub PR/commit inspection read tests (WS-03): projections exclude
// PR bodies and commit message bodies; owner/repo/number/sha/state are
// validated before any network call; errors stay redacted. LEVEL 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createGitHubAppBroker, BrokerError } from "../src/adapters/github-app-broker.mjs";
import { Ledger } from "../src/ledger.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const T = 1_700_000_700_000;
const TOKEN = "ghs_pr_read_token";
const SHA = "b".repeat(40);
const SHA2 = "c".repeat(40);

const brokerWith = (fetchImpl) => createGitHubAppBroker({
  appId: "12345", privateKey: privatePem, ledger: new Ledger(":memory:"), fetchImpl, nowFn: () => T,
});
const jsonRes = (body, { status = 200 } = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});

const prRaw = (over = {}) => ({
  number: 17,
  title: "Add thing",
  state: "open",
  draft: false,
  merged: false,
  mergeable: true,
  body: "PR BODY MUST NOT SURFACE " + "x".repeat(50),
  user: { login: "dev1" },
  head: { ref: "feature-1", sha: SHA, repo: { full_name: "acme/widgets" } },
  base: { ref: "main", sha: SHA2, repo: { full_name: "acme/widgets" } },
  html_url: "https://github.com/acme/widgets/pull/17",
  ...over,
});

test("getPullRequest: installation-token auth, projection excludes body/url", async () => {
  const seen = [];
  const broker = brokerWith(async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.Authorization });
    return jsonRes(prRaw());
  });
  const pr = await broker.getPullRequest({ owner: "acme", repo: "widgets", number: 17, installationToken: TOKEN });
  assert.equal(seen[0].auth, `Bearer ${TOKEN}`);
  assert.match(seen[0].url, /\/repos\/acme\/widgets\/pulls\/17$/);
  assert.deepEqual(pr, {
    number: 17, title: "Add thing", state: "open", draft: false, merged: false,
    mergeable: true, headRef: "feature-1", headSha: SHA, baseRef: "main", baseSha: SHA2, userLogin: "dev1",
  });
  assert.ok(!JSON.stringify(pr).includes("MUST NOT SURFACE"));
  assert.ok(!JSON.stringify(pr).includes(TOKEN));
});

test("getPullRequest defaults to App JWT when no token supplied", async () => {
  let auth;
  const broker = brokerWith(async (url, init) => { auth = init.headers.Authorization; return jsonRes(prRaw()); });
  await broker.getPullRequest({ owner: "acme", repo: "widgets", number: 17 });
  assert.match(auth, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
});

test("PR/commit argument validation happens before any network call", async () => {
  let calls = 0;
  const broker = brokerWith(async () => { calls++; return jsonRes(prRaw()); });
  await assert.rejects(() => broker.getPullRequest({ owner: "a/b", repo: "w", number: 1 }), TypeError);
  await assert.rejects(() => broker.getPullRequest({ owner: "a", repo: "..", number: 1 }), TypeError);
  await assert.rejects(() => broker.getPullRequest({ owner: "a", repo: "w", number: 0 }), TypeError);
  await assert.rejects(() => broker.getPullRequest({ owner: "a", repo: "w", number: 1.5 }), TypeError);
  await assert.rejects(() => broker.getPullRequest({ owner: "a", repo: "w", number: "3" }), TypeError);
  await assert.rejects(() => broker.getPullRequest({ owner: "a", repo: "w", number: 1, installationToken: "" }), TypeError);
  await assert.rejects(() => broker.getCommit({ owner: "a", repo: "w", sha: "ZZZ" }), TypeError);
  await assert.rejects(() => broker.getCommit({ owner: "a", repo: "w", sha: "abc" }), TypeError);
  await assert.rejects(() => broker.listPullRequests({ owner: "a", repo: "w", state: "merged" }), TypeError);
  assert.equal(calls, 0);
});

test("listPullRequests projects arrays and passes state/pagination", async () => {
  let url;
  const broker = brokerWith(async (u) => { url = String(u); return jsonRes([prRaw(), prRaw({ number: 18, draft: true })]); });
  const out = await broker.listPullRequests({ owner: "acme", repo: "widgets", state: "all", perPage: 5, page: 2, installationToken: TOKEN });
  assert.match(url, /state=all&per_page=5&page=2/);
  assert.equal(out.length, 2);
  assert.equal(out[1].draft, true);
  const bad = brokerWith(async () => jsonRes({ message: "no" }));
  await assert.rejects(() => bad.listPullRequests({ owner: "a", repo: "w" }), /not an array/);
});

test("malformed PR/commit records fail closed", async () => {
  const badSha = brokerWith(async () => jsonRes(prRaw({ head: { ref: "x", sha: "not-hex" } })));
  await assert.rejects(() => badSha.getPullRequest({ owner: "a", repo: "w", number: 1 }), /malformed commit sha/);
  const noNumber = brokerWith(async () => jsonRes(prRaw({ number: "17" })));
  await assert.rejects(() => noNumber.getPullRequest({ owner: "a", repo: "w", number: 17 }), /malformed pull request/);
  const badCommit = brokerWith(async () => jsonRes({ sha: "nope", commit: {} }));
  await assert.rejects(() => badCommit.getCommit({ owner: "a", repo: "w", sha: SHA }), /malformed commit/);
});

test("getCommit: subject line only, tree/parents/verification projection", async () => {
  const broker = brokerWith(async (url, init) => {
    assert.match(String(url), new RegExp(`/commits/${SHA}$`));
    assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
    return jsonRes({
      sha: SHA,
      commit: {
        message: "Fix the thing\n\nLong body that must not surface\nmore body",
        tree: { sha: SHA2 },
        author: { date: "2024-01-01T00:00:00Z" },
        committer: { date: "2024-01-02T00:00:00Z" },
        verification: { verified: true, reason: "valid" },
      },
      parents: [{ sha: SHA2 }, { sha: "garbage" }],
    });
  });
  const c = await broker.getCommit({ owner: "acme", repo: "widgets", sha: SHA, installationToken: TOKEN });
  assert.deepEqual(c, {
    sha: SHA, treeSha: SHA2, subject: "Fix the thing",
    authorDate: "2024-01-01T00:00:00Z", committerDate: "2024-01-02T00:00:00Z",
    parents: [SHA2], verified: true,
  });
  assert.ok(!JSON.stringify(c).includes("must not surface"));
});

test("HTTP 404 PR read -> redacted BrokerError with status, token absent", async () => {
  const broker = brokerWith(async () => jsonRes({ message: `Not Found token=${TOKEN}` }, { status: 404 }));
  await assert.rejects(
    () => broker.getPullRequest({ owner: "acme", repo: "widgets", number: 99, installationToken: TOKEN }),
    (e) => e instanceof BrokerError && e.status === 404 && !e.message.includes(TOKEN),
  );
});

test("title capped at 256 chars in projection", async () => {
  const broker = brokerWith(async () => jsonRes(prRaw({ title: "t".repeat(1000) })));
  const pr = await broker.getPullRequest({ owner: "a", repo: "w", number: 1 });
  assert.equal(pr.title.length, 256);
});
