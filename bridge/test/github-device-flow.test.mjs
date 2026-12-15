import test from "node:test";
import assert from "node:assert/strict";
import { GitHubDeviceAuthError, pollGitHubDeviceFlow, refreshGitHubUserToken, startGitHubDeviceFlow } from "../src/github-device-flow.mjs";

const clientId = "Iv1.1234567890abcdef";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("starts device flow with offline access and no repository scoping", async () => {
  let urlSeen;
  const result = await startGitHubDeviceFlow({
    clientId,
    fetchImpl: async (url, options) => {
      urlSeen = new URL(url);
      assert.equal(options.method, "POST");
      return json({ device_code: "device-code", user_code: "ABCD-EFGH", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
    },
  });
  assert.equal(urlSeen.searchParams.get("scope"), "offline_access");
  // repository_id is not a documented device/code parameter and must never
  // be sent (multi-repository installations; see live failure analysis).
  assert.equal(urlSeen.searchParams.get("repository_id"), null);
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
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90,
    nowImpl: () => 1000, sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async (url) => {
      // Token exchange must not be repository-scoped: the resulting token
      // covers all authorized installations (discovery happens afterwards).
      assert.equal(new URL(url).searchParams.get("repository_id"), null);
      return ++calls === 1
        ? json({ error: "authorization_pending" })
        : json({ access_token: "access-value", refresh_token: "refresh-value", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" });
    },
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

// Regression: after the browser reported success, enrollment failed with the
// opaque github_device_flow_error because post-authorization OAuth errors
// (e.g. unverified_user_email) were not mapped and the real error name was
// discarded. Each documented GitHub error must now surface distinctly.
test("maps every documented post-authorization device-flow error distinctly", async () => {
  const cases = [
    ["incorrect_client_credentials", "github_client_id_rejected"],
    ["incorrect_device_code", "github_device_code_invalid"],
    ["bad_verification_code", "github_bad_verification_code"],
    ["unsupported_grant_type", "github_unsupported_grant_type"],
    ["device_flow_disabled", "github_device_flow_disabled"],
    ["unverified_user_email", "github_unverified_user_email"],
  ];
  for (const [githubError, code] of cases) {
    await assert.rejects(() => pollGitHubDeviceFlow({
      clientId, deviceCode: "device-code", interval: 5, expiresIn: 60,
      nowImpl: () => 1000, sleepImpl: async () => {},
      fetchImpl: async () => json({ error: githubError, error_description: "private detail" }),
    }), (error) => error instanceof GitHubDeviceAuthError &&
      error.code === code && error.message === code &&
      error.githubError === githubError && error.httpStatus === 200 &&
      !error.message.includes("private detail"));
  }
});

test("surfaces an unknown allowlisted GitHub error name without server text", async () => {
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 60,
    nowImpl: () => 1000, sleepImpl: async () => {},
    fetchImpl: async () => json({ error: "some_future_error", error_description: "tok_should_never_appear" }, 503),
  }), (error) => error.code === "github_device_flow_error:some_future_error" &&
    error.githubError === "some_future_error" && error.httpStatus === 503 &&
    !error.message.includes("tok_should_never_appear"));
});

test("never reflects a non-allowlisted error value into the message", async () => {
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 60,
    nowImpl: () => 1000, sleepImpl: async () => {},
    fetchImpl: async () => json({ error: "Bad Error WITH SECRET tok_leak", error_description: "tok_leak" }),
  }), (error) => error.code === "github_device_flow_error" &&
    error.githubError === undefined && !error.message.includes("tok_leak") && !error.message.includes("SECRET"));
});

test("honors the interval GitHub returns with slow_down", async () => {
  const waits = [];
  let calls = 0;
  await pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90,
    nowImpl: () => 1000, sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async () => ++calls === 1
      ? json({ error: "slow_down", interval: 20 })
      : json({ access_token: "access-value", refresh_token: "refresh-value", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" }),
  });
  assert.deepEqual(waits, [5000, 20000]);
});

// Regression: live enrollment died with github_token_poll_failed when a
// single fetch rejected (network/timeout/OS suspension while the user was
// in the browser). A rejected fetch yields no GitHub response to map, and
// aborting on the first blip wasted the whole 15-minute device code.
test("keeps polling after transient fetch failures until authorized", async () => {
  const waits = [];
  let calls = 0;
  const result = await pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90,
    nowImpl: () => 1000, sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async () => {
      calls++;
      if (calls <= 2) { const e = new TypeError("fetch failed https://github.com/login/oauth/access_token?device_code=tok_leak"); throw e; }
      if (calls === 3) return json({ error: "authorization_pending" });
      return json({ access_token: "access-value", refresh_token: "refresh-value", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" });
    },
  });
  assert.equal(result.accessToken, "access-value");
  assert.deepEqual(waits, [5000, 5000, 5000, 5000]);
});

test("reports the sanitized fetch-failure cause only after the deadline", async () => {
  let now = 1000;
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 12,
    nowImpl: () => now,
    sleepImpl: async (ms) => { now += ms; },
    fetchImpl: async () => { const e = new Error("boom device_code=tok_leak"); e.name = "TimeoutError"; throw e; },
  }), (error) => error.code === "github_token_poll_failed:TimeoutError" &&
    error.githubError === "TimeoutError" && !error.message.includes("tok_leak") && !error.message.includes("boom"));
});

test("does not name a non-allowlisted fetch-failure cause", async () => {
  let now = 1000;
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 12,
    nowImpl: () => now,
    sleepImpl: async (ms) => { now += ms; },
    fetchImpl: async () => { const e = new Error("device_code=tok_leak"); e.name = "WeirdLeakError"; throw e; },
  }), (error) => error.code === "github_token_poll_failed" &&
    error.githubError === undefined && !error.message.includes("tok_leak"));
});

test("still cancels promptly when the caller aborts during a failed fetch", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => pollGitHubDeviceFlow({
    clientId, deviceCode: "device-code", interval: 5, expiresIn: 90,
    signal: controller.signal,
    nowImpl: () => 1000, sleepImpl: async () => {},
    fetchImpl: async () => { throw new TypeError("fetch failed"); },
  }), (error) => error.code === "device_authorization_cancelled");
});

test("maps rejected refresh credentials to a safe error", async () => {
  await assert.rejects(() => refreshGitHubUserToken({
    clientId, refreshToken: "refresh-invalid",
    fetchImpl: async () => json({ error: "bad_refresh_token", error_description: "private detail" }),
  }), (error) => error.code === "github_refresh_rejected" && !error.message.includes("private detail"));
});
