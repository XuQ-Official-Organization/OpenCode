import test from "node:test";
import assert from "node:assert/strict";
import { GitHubAuthManager } from "../src/github-auth-manager.mjs";

const passphrase = "a-local-test-passphrase";
const initial = {
  accessToken: "access-old",
  refreshToken: "refresh-old",
  accessTokenExpiresAt: 100_000,
  refreshTokenExpiresAt: 900_000,
  tokenType: "bearer",
};

function fakeStore(saved = null) {
  return {
    saved,
    async save(value, suppliedPassphrase) {
      assert.equal(suppliedPassphrase, passphrase);
      this.saved = value;
    },
    async load(suppliedPassphrase) {
      assert.equal(suppliedPassphrase, passphrase);
      if (!this.saved) throw new Error("missing");
      return this.saved;
    },
    async clear() { this.saved = null; },
  };
}

const json = (body) => new Response(JSON.stringify(body), { status: 200 });

test("enrolls through device flow and stores tokens without returning them", async () => {
  const store = fakeStore();
  let displayed;
  let call = 0;
  const manager = new GitHubAuthManager({
    clientId: "AUXQENTCLIENT123456789",
    repositoryId: 1496304845,
    credentialStore: store,
    nowImpl: () => 10_000,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      call += 1;
      return call === 1
        ? json({ device_code: "device-private", user_code: "ABCD-EFGH", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 })
        : json({ access_token: "access-secret", refresh_token: "refresh-secret", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" });
    },
  });
  const result = await manager.enroll({ passphrase, onDeviceCode: async (challenge) => { displayed = challenge; } });
  assert.deepEqual(displayed, { userCode: "ABCD-EFGH", verificationUri: "https://github.com/login/device", expiresIn: 900 });
  assert.deepEqual(result, { authorized: true, accessTokenExpiresAt: 28_810_000 });
  assert.equal(store.saved.accessToken, "access-secret");
});

test("returns a still-valid access token without refreshing", async () => {
  const store = fakeStore(initial);
  const manager = new GitHubAuthManager({
    clientId: "AUXQENTCLIENT123456789", credentialStore: store, nowImpl: () => 20_000,
    fetchImpl: async () => { throw Error("must not refresh"); },
  });
  assert.equal(await manager.getAccessToken(passphrase), "access-old");
});

test("refreshes expiring access tokens and atomically replaces both tokens", async () => {
  const store = fakeStore({ ...initial, accessTokenExpiresAt: 30_000 });
  const manager = new GitHubAuthManager({
    clientId: "AUXQENTCLIENT123456789", credentialStore: store, nowImpl: () => 20_000,
    fetchImpl: async () => json({ access_token: "access-new", refresh_token: "refresh-new", expires_in: 28800, refresh_token_expires_in: 15897600, token_type: "bearer" }),
  });
  assert.equal(await manager.getAccessToken(passphrase), "access-new");
  assert.equal(store.saved.refreshToken, "refresh-new");
});

test("requires reauthorization after refresh token expiry", async () => {
  const store = fakeStore({ ...initial, accessTokenExpiresAt: 10_000, refreshTokenExpiresAt: 15_000 });
  const manager = new GitHubAuthManager({
    clientId: "AUXQENTCLIENT123456789", credentialStore: store, nowImpl: () => 20_000,
    fetchImpl: async () => { throw Error("must not call GitHub"); },
  });
  await assert.rejects(() => manager.getAccessToken(passphrase), /github_reauthorization_required/);
});

test("clears local credentials without claiming GitHub authorization was revoked", async () => {
  const store = fakeStore(initial);
  const manager = new GitHubAuthManager({ clientId: "AUXQENTCLIENT123456789", credentialStore: store });
  assert.deepEqual(await manager.clearLocalAuthorization(), { cleared: true, remoteAuthorizationRevoked: false });
  assert.equal(store.saved, null);
});
