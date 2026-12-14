import test from "node:test";
import assert from "node:assert/strict";
import { GitHubDeviceAuthError, pollGitHubDeviceFlow, refreshGitHubUserToken, startGitHubDeviceFlow } from "../src/github-device-flow.mjs";

const clientId = "AUXQENTCLIENT123456789";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("starts device flow with offline access and repository restriction", async () => {
  let urlSeen;
  const result = await startGitHubDeviceFlow({
    clientId, repositoryId: 1496304845,
    fetchImpl: async (url, options) => {
      urlSeen = new URL(url);
      assert.equal(options.method, "POST");
      return json({ device_code: "device-code", user_code: "ABCD-EFGH", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
    },
  });
  assert.equal(urlSeen.searchParams.get("scope"), "offline_access");
  assert.equal(urlSeen.searchParams.get("repository_id"), "1496304845");
  assert.equal(result.userCode, "ABCD-EFGH");
});

test("rejects missing client ID before network access", async () => {
  await assert.rejects(() => startGitHubDeviceFlow({ clientId: "", fetchImpl: async () => { throw Error("unexpected"); } }),
    (error) => error instanceof GitHubDeviceAuthError && error.code === "github_app_client_id_missing_or_invalid");
});

test("handles authorization_pending then returns expiring tokens", async () => {
  const waits = [];
  let calls = 0;
  const result = await pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90, repositoryId: 1496304845,
    nowImpl: () => 1000, sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async () => ++calls === 1
      ? json({ error: "authorization_pending" })
      : json({ access_token: "access-value", refresh_token: "refresh-value", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" }),
  });
  assert.deepEqual(waits, [5000, 5000]);
  assert.equal(result.accessToken, "access-value");
  assert.equal(result.refreshToken, "refresh-value");
});

test("adds five seconds after slow_down", async () => {
  const waits = [];
  let calls = 0;
  await pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90,
    nowImpl: () => 1000, sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async () => ++calls === 1
      ? json({ error: "slow_down" })
      : json({ access_token: "access-value", refresh_token: "refresh-value", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" }),
  });
  assert.deepEqual(waits, [5000, 10000]);
});

test("stops when authorization is denied", async () => {
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 60,
    nowImpl: () => 1000, sleepImpl: async () => {}, fetchImpl: async () => json({ error: "access_denied" }),
  }), (error) => error.code === "github_authorization_denied");
});

test("requires expiring access and refresh tokens", async () => {
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 60,
    nowImpl: () => 1000, sleepImpl: async () => {}, fetchImpl: async () => json({ access_token: "access-value" }),
  }), (error) => error.code === "github_expiring_tokens_required");
});

test("refreshes expiring user tokens", async () => {
  const result = await refreshGitHubUserToken({
    clientId, refreshToken: "refresh-old",
    fetchImpl: async (url) => {
      assert.equal(new URL(url).searchParams.get("grant_type"), "refresh_token");
      return json({ access_token: "access-new", refresh_token: "refresh-new", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" });
    },
  });
  assert.equal(result.accessToken, "access-new");
  assert.equal(result.refreshToken, "refresh-new");
});

test("maps rejected refresh credentials to a safe error", async () => {
  await assert.rejects(() => refreshGitHubUserToken({
    clientId, refreshToken: "refresh-invalid",
    fetchImpl: async () => json({ error: "bad_refresh_token", error_description: "private detail" }),
  }), (error) => error.code === "github_refresh_rejected" && !error.message.includes("private detail"));
});
