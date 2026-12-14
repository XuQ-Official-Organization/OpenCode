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
    this.sleepImpl = sleepImpl;
    this.cachedAccessToken = null;
    this.cachedAccessTokenExpiresAt = 0;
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
      repositoryId: this.repositoryId,
      fetchImpl: this.fetchImpl,
      sleepImpl: this.sleepImpl,
      nowImpl: this.nowImpl,
      signal,
    });

    const now = this.nowImpl();
    const accessTokenExpiresAt = now + tokens.accessTokenExpiresIn * 1000;
    await this.credentialStore.save({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt: now + tokens.refreshTokenExpiresIn * 1000,
      tokenType: tokens.tokenType,
    }, passphrase);

    this.cachedAccessToken = tokens.accessToken;
    this.cachedAccessTokenExpiresAt = accessTokenExpiresAt;
    return { authorized: true, accessTokenExpiresAt };
  }

  async getAccessToken(passphrase) {
    const now = this.nowImpl();
    if (this.cachedAccessToken && this.cachedAccessTokenExpiresAt > now + 60_000) {
      return this.cachedAccessToken;
    }

    const saved = await this.credentialStore.load(passphrase);
    if (saved.accessTokenExpiresAt > now + 60_000) {
      this.cachedAccessToken = saved.accessToken;
      this.cachedAccessTokenExpiresAt = saved.accessTokenExpiresAt;
      return saved.accessToken;
    }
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
    this.cachedAccessToken = next.accessToken;
    this.cachedAccessTokenExpiresAt = next.accessTokenExpiresAt;
    return next.accessToken;
  }

  dispose() {
    this.cachedAccessToken = null;
    this.cachedAccessTokenExpiresAt = 0;
  }

  async clearLocalAuthorization() {
    if (typeof this.credentialStore.clear !== "function") {
      throw new Error("github_auth_credential_store_clear_unsupported");
    }
    await this.credentialStore.clear();
    this.cachedAccessToken = null;
    this.cachedAccessTokenExpiresAt = 0;
    return { cleared: true, remoteAuthorizationRevoked: false };
  }
}
