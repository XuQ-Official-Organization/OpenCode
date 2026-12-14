import {
  startGitHubDeviceFlow,
  pollGitHubDeviceFlow,
  refreshGitHubUserToken,
} from "./github-device-flow.mjs";

export class GitHubAuthManager {
  constructor({
    clientId,
    repositoryId,
    credentialStore,
    fetchImpl = fetch,
    nowImpl = () => Date.now(),
    sleepImpl,
  }) {
    if (!credentialStore || typeof credentialStore.save !== "function" ||
        typeof credentialStore.load !== "function") {
      throw new Error("github_auth_credential_store_required");
    }
    this.clientId = clientId;
    this.repositoryId = repositoryId;
    this.credentialStore = credentialStore;
    this.fetchImpl = fetchImpl;
    this.nowImpl = nowImpl;
    this.sleepImpl = sleepImpl;\n    this.cachedAccessToken = null;\n    this.cachedAccessTokenExpiresAt = 0;
  }

  async enroll({ passphrase, onDeviceCode, signal }) {
    if (typeof onDeviceCode !== "function") throw new Error("github_auth_device_display_required");
    const challenge = await startGitHubDeviceFlow({
      clientId: this.clientId,
      repositoryId: this.repositoryId,
      fetchImpl: this.fetchImpl,
    });

    await onDeviceCode({
      userCode: challenge.userCode,
      verificationUri: challenge.verificationUri,
      expiresIn: challenge.expiresIn,
    });

    const tokens = await pollGitHubDeviceFlow({
      clientId: this.clientId,
      deviceCode: challenge.deviceCode,
      interval: challenge.interval,
      expiresIn: challenge.expiresIn,
      fetchImpl: this.fetchImpl,
      sleepImpl: this.sleepImpl,
      nowImpl: this.nowImpl,
      signal,
    });

    const now = this.nowImpl();
    await this.credentialStore.save({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: now + tokens.accessTokenExpiresIn * 1000,
      refreshTokenExpiresAt: now + tokens.refreshTokenExpiresIn * 1000,
      tokenType: tokens.tokenType,
    }, passphrase);

    this.cachedAccessToken = tokens.accessToken;\n    this.cachedAccessTokenExpiresAt = now + tokens.accessTokenExpiresIn * 1000;\n    return { authorized: true, accessTokenExpiresAt: this.cachedAccessTokenExpiresAt };
  }

  async getAccessToken(passphrase) {
    const saved = await this.credentialStore.load(passphrase);
    const now = this.nowImpl();
    if (saved.accessTokenExpiresAt > now + 60_000) return saved.accessToken;
    if (saved.refreshTokenExpiresAt <= now) throw new Error("github_reauthorization_required");

    const refreshed = await refreshGitHubUserToken({
      clientId: this.clientId,
      refreshToken: saved.refreshToken,
      fetchImpl: this.fetchImpl,
    });
    const updatedAt = this.nowImpl();
    const next = {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      accessTokenExpiresAt: updatedAt + refreshed.accessTokenExpiresIn * 1000,
      refreshTokenExpiresAt: updatedAt + refreshed.refreshTokenExpiresIn * 1000,
      tokenType: refreshed.tokenType,
    };
    await this.credentialStore.save(next, passphrase);
    return next.accessToken;
  }

  async clearLocalAuthorization() {
    if (typeof this.credentialStore.clear !== "function") {
      throw new Error("github_auth_credential_store_clear_unsupported");
    }
    await this.credentialStore.clear();
    return { cleared: true, remoteAuthorizationRevoked: false };
  }
}
