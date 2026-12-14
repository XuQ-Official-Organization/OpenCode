import test from "node:test";
import assert from "node:assert/strict";
import { GitHubTaskPoller } from "../src/github-task-poller.mjs";

test("polls successive pages until an empty page", async () => {
  const pages = [];
  const inbox = {
    async pollOnce(page) {
      pages.push(page);
      return page < 3 ? [{ status: "received", issueNumber: page }] : [];
    },
  };
  const poller = new GitHubTaskPoller({ inbox, maxPagesPerCycle: 5 });
  const result = await poller.pollAll();
  assert.deepEqual(pages, [1, 2, 3]);
  assert.equal(result.length, 2);
});

test("respects configured page bound", async () => {
  const pages = [];
  const poller = new GitHubTaskPoller({
    inbox: { async pollOnce(page) { pages.push(page); return [{ page }]; } },
    maxPagesPerCycle: 2,
  });
  assert.equal((await poller.pollAll()).length, 2);
  assert.deepEqual(pages, [1, 2]);
});

test("uses exponential backoff after a polling failure and stops on abort", async () => {
  const controller = new AbortController();
  const waits = [];
  const errors = [];
  let calls = 0;
  const poller = new GitHubTaskPoller({
    inbox: { async pollOnce() { calls += 1; if (calls === 1) throw Object.assign(new Error("offline"), { code: "github_api_unreachable" }); return []; } },
    baseIntervalMs: 1000,
    maxBackoffMs: 10_000,
    sleepImpl: async (ms) => {
      waits.push(ms);
      if (waits.length === 2) controller.abort();
    },
    onError: async (event) => errors.push(event),
  });
  const result = await poller.run({ signal: controller.signal });
  assert.deepEqual(waits, [2000, 1000]);
  assert.equal(errors[0].code, "github_api_unreachable");
  assert.equal(result.stopped, true);
});

test("honors server retry-after while bounding maximum backoff", async () => {
  const controller = new AbortController();
  const waits = [];
  const poller = new GitHubTaskPoller({
    inbox: { async pollOnce() { throw Object.assign(new Error("limited"), { code: "github_rate_limited_or_forbidden", retryAfterSeconds: 90 }); } },
    baseIntervalMs: 1000,
    maxBackoffMs: 60_000,
    sleepImpl: async (ms) => { waits.push(ms); controller.abort(); },
  });
  await poller.run({ signal: controller.signal });
  assert.deepEqual(waits, [60_000]);
});

test("stops immediately when already aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const poller = new GitHubTaskPoller({ inbox: { async pollOnce() { calls += 1; return []; } } });
  assert.deepEqual(await poller.run({ signal: controller.signal }), { stopped: true });
  assert.equal(calls, 0);
});

test("reports accepted and rejected intake counts separately", async () => {
  const controller = new AbortController();
  let cycle;
  const poller = new GitHubTaskPoller({
    inbox: {
      async pollOnce(page) {
        return page === 1
          ? [{ status: "received" }, { status: "rejected" }, { status: "already_received" }]
          : [];
      },
    },
    sleepImpl: async () => controller.abort(),
    onCycle: async (event) => { cycle = event; },
  });
  await poller.run({ signal: controller.signal });
  assert.deepEqual(cycle, { received: 2, rejected: 1, scanned: 3 });
});
