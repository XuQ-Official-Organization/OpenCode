import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { OpenCodeV2Client } from "../src/opencode-v2-client.mjs";

const workspace = "/data/data/com.termux/files/home/OpenCode";
const task = {
  id: "task_1234567890",
  action: "task.plan",
  repository: "XuQ-Official-Organization/OpenCode",
  payload: { prompt: "Prepare a plan only", title: "Bridge plan" },
};
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

test("reads OpenCode V2 server info without mutation", async () => {
  let request;
  const client = new OpenCodeV2Client({
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return json({ version: "2.0.0", pid: 100 });
    },
  });
  const info = await client.getInfo();
  assert.equal(info.version, "2.0.0");
  assert.equal(request.url.pathname, "/api/info");
  assert.equal(request.options.method, "GET");
});

test("sends OpenCode Basic auth using the fixed username", async () => {
  let authorization;
  const client = new OpenCodeV2Client({
    passwordProvider: async () => "local-password",
    fetchImpl: async (_url, options) => {
      authorization = options.headers.authorization;
      return json({ version: "2.0.0" });
    },
  });
  await client.getInfo();
  assert.equal(authorization, "Basic " + Buffer.from("opencode:local-password").toString("base64"));
});

test("queueing is disabled by default and performs no API calls", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({ fetchImpl: async () => { calls += 1; return json({}); } });
  await assert.rejects(() => client.queueTask(task, { approved: true }),
    (error) => error.code === "opencode_queue_capability_disabled");
  assert.equal(calls, 0);
});

test("requires per-task approval even when queue capability is enabled", async () => {
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    fetchImpl: async () => json({}),
  });
  await assert.rejects(() => client.queueTask(task), (error) => error.code === "opencode_task_approval_required");
});

test("queues a task into the configured workspace without starting the agent", async () => {
  const requests = [];
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      if (requests.length === 1) return json({ version: "2.1.0" });
      if (requests.length === 2) return json({ directory: workspace, project: { id: "project_1", directory: workspace, canonical: workspace } });
      if (requests.length === 3) return json({ data: { id: "ses_1234567890abcdef" } });
      if (requests.length === 4) return json({ data: [] });
      return json({ data: { id: "msg_1234567890abcdef" } });
    },
  });
  const result = await client.queueTask(task, { approved: true });
  assert.equal(result.queued, true);
  assert.equal(result.started, false);
  assert.equal(result.executionAllowed, false);
  assert.equal(requests[0].url.pathname, "/api/info");
  assert.equal(requests[1].url.pathname, "/api/location");
  assert.equal(requests[1].url.searchParams.get("location[directory]"), workspace);
  assert.equal(requests[2].url.pathname, "/api/session");
  assert.equal(JSON.parse(requests[2].options.body).location.directory, workspace);
  assert.equal(requests[3].url.pathname, "/api/session/ses_1234567890abcdef/inbox");
  assert.equal(requests[4].url.pathname, "/api/session/ses_1234567890abcdef/prompt");
  const body = JSON.parse(requests[4].options.body);
  assert.match(body.text, /^Prepare a plan only/);
  assert.match(body.text, /manually resumes this session/);
  assert.match(body.text, /Do not access secrets, deploy, merge, or modify production systems/);
  assert.equal(body.resume, false);
  assert.equal(body.delivery, "queue");
  assert.equal(body.id, result.messageId);
});

test("refuses execution actions even when a task is approved", async () => {
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    fetchImpl: async () => json({}),
  });
  await assert.rejects(() => client.queueTask({ ...task, action: "task.execute" }, { approved: true }),
    (error) => error.code === "opencode_action_not_permitted");
});

test("refuses unsafe endpoint and remote plain HTTP", () => {
  assert.throws(() => new OpenCodeV2Client({ baseUrl: "http://192.168.0.10:4096" }),
    (error) => error.code === "opencode_endpoint_unsafe");
});

test("maps authentication errors without leaking server response body", async () => {
  const client = new OpenCodeV2Client({
    fetchImpl: async () => json({ message: "private server detail" }, 401),
  });
  await assert.rejects(() => client.getInfo(),
    (error) => error.code === "opencode_authentication_required" && !error.message.includes("private server detail"));
});

test("lists sessions and messages with bounded query parameters", async () => {
  const urls = [];
  const client = new OpenCodeV2Client({
    fetchImpl: async (url) => { urls.push(new URL(url)); return json({ data: [] }); },
  });
  await client.listSessions({ limit: 10, order: "asc" });
  await client.listMessages("ses_1234567890", { limit: 20, order: "desc" });
  assert.equal(urls[0].searchParams.get("limit"), "10");
  assert.equal(urls[0].searchParams.get("order"), "asc");
  assert.equal(urls[1].searchParams.get("limit"), "20");
});

test("cancels a queued inbox message using the documented DELETE route", async () => {
  let request;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(await client.cancelPendingPrompt("ses_1234567890", "msg_1234567890"), null);
  assert.equal(request.options.method, "DELETE");
  assert.equal(request.url.pathname, "/api/session/ses_1234567890/inbox/msg_1234567890");
});

test("rejects invalid session and message IDs before network access", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({ allowQueueing: true, fetchImpl: async () => { calls += 1; return json({}); } });
  await assert.rejects(() => client.getSession("../etc/passwd"), (error) => error.code === "invalid_session_id");
  await assert.rejects(() => client.cancelPendingPrompt("ses_1234567890", "../bad"), (error) => error.code === "invalid_message_id");
  assert.equal(calls, 0);
});

test("refuses task queueing until a workspace directory is configured", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({ allowQueueing: true, fetchImpl: async () => { calls += 1; return json({}); } });
  await assert.rejects(() => client.queueTask(task, { approved: true }),
    (error) => error.code === "opencode_workspace_not_configured");
  assert.equal(calls, 0);
});

test("refuses a workspace location mismatch before creating a session", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async () => { calls += 1; return calls === 1 ? json({ version: "2.0.0" }) : json({ directory: "/different/workspace", project: {} }); },
  });
  await assert.rejects(() => client.queueTask(task, { approved: true }),
    (error) => error.code === "opencode_workspace_location_mismatch");
  assert.equal(calls, 2);
});

test("reads the OpenCode default location without exposing it in diagnostics", async () => {
  let url;
  const client = new OpenCodeV2Client({
    fetchImpl: async (value) => {
      url = new URL(value);
      return json({ directory: workspace, project: { id: "project_1", directory: workspace, canonical: workspace } });
    },
  });
  const result = await client.getLocation();
  assert.equal(url.pathname, "/api/location");
  assert.equal(result.directory, workspace);
});

test("refuses a task from a repository outside the configured repository", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async () => { calls += 1; return json({ version: "2.0.0" }); },
  });
  await assert.rejects(() => client.queueTask({ ...task, repository: "other-org/other-repo" }, { approved: true }),
    (error) => error.code === "opencode_repository_not_allowlisted");
  assert.equal(calls, 0);
});

test("requires a repository allowlist before queueing", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    fetchImpl: async () => { calls += 1; return json({ version: "2.0.0" }); },
  });
  await assert.rejects(() => client.queueTask(task, { approved: true }),
    (error) => error.code === "opencode_repository_not_configured");
  assert.equal(calls, 0);
});

test("refuses non-V2 servers before creating or queuing a session", async () => {
  let calls = 0;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async () => { calls += 1; return json({ version: "1.9.0" }); },
  });
  await assert.rejects(() => client.queueTask(task, { approved: true }),
    (error) => error.code === "opencode_v2_required");
  assert.equal(calls, 1);
});

test("does not duplicate a queued prompt after a retry", async () => {
  const digest = createHash("sha256").update(task.id, "utf8").digest("hex").slice(0, 32);
  const sessionId = "ses_" + digest;
  const messageId = "msg_" + digest;
  const requests = [];
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      if (requests.length === 1) return json({ version: "2.1.0" });
      if (requests.length === 2) return json({ directory: workspace, project: { id: "p", directory: workspace, canonical: workspace } });
      if (requests.length === 3) return json({ message: "already exists" }, 409);
      if (requests.length === 4) return json({ data: { id: sessionId } });
      return json({ data: [{ id: messageId }] });
    },
  });
  const result = await client.queueTask(task, { approved: true });
  assert.equal(result.alreadyQueued, true);
  assert.equal(result.messageId, messageId);
  assert.equal(requests.length, 5);
  assert.equal(requests[4].url.pathname, "/api/session/" + sessionId + "/inbox");
});

test("formats structured task payloads into a readable review prompt", async () => {
  let prompt;
  const client = new OpenCodeV2Client({
    allowQueueing: true,
    allowedDirectory: workspace,
    allowedRepository: "XuQ-Official-Organization/OpenCode",
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/info") return json({ version: "2.1.0" });
      if (parsed.pathname === "/api/location") return json({ directory: workspace, project: {} });
      if (parsed.pathname === "/api/session" && options.method === "POST") return json({ data: { id: "ses_1234567890abcdef" } });
      if (parsed.pathname.endsWith("/inbox")) return json({ data: [] });
      if (parsed.pathname.endsWith("/prompt")) {
        prompt = JSON.parse(options.body).text;
        return json({ data: { id: "msg_1234567890abcdef" } });
      }
      throw new Error("unexpected route");
    },
  });
  await client.queueTask({
    ...task,
    payload: {
      title: "Implement the bridge",
      objective: "Complete the queue-only handoff.",
      acceptanceCriteria: ["No duplicate prompts", "No automatic resume"],
      constraints: ["No production changes"],
    },
  }, { approved: true });
  assert.match(prompt, /Task: Implement the bridge/);
  assert.ok(prompt.includes("Objective:\nComplete the queue-only handoff."));
  assert.match(prompt, /- No duplicate prompts/);
  assert.match(prompt, /- No production changes/);
  assert.match(prompt, /manually resumes this session/);
});

test("allows cancellation of an existing pending prompt after queueing is disabled", async () => {
  let request;
  const client = new OpenCodeV2Client({
    allowQueueing: false,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(await client.cancelPendingPrompt("ses_1234567890", "msg_1234567890"), null);
  assert.equal(request.options.method, "DELETE");
});
