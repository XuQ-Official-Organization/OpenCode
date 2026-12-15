import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EncryptedCredentialStore } from "../src/credential-store.mjs";

const credentials = {
  accessToken: "access-token-value",
  refreshToken: "refresh-token-value",
  accessTokenExpiresAt: 2_000_000_000_000,
  refreshTokenExpiresAt: 2_010_000_000_000,
  tokenType: "bearer",
};
const passphrase = "local-test-passphrase-strong";

async function withStore(run) {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-credentials-"));
  try {
    await run(directory, new EncryptedCredentialStore(join(directory, "private", "credentials.enc")));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("encrypts and decrypts credentials with the correct passphrase", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    assert.deepEqual(await store.load(passphrase), credentials);
  });
});

test("does not write plaintext token values to disk", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    const contents = await readFile(store.filePath, "utf8");
    assert.equal(contents.includes(credentials.accessToken), false);
    assert.equal(contents.includes(credentials.refreshToken), false);
  });
});

test("creates credential file with owner-only permissions", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    const info = await stat(store.filePath);
    assert.equal(info.mode & 0o077, 0);
  });
});

test("rejects incorrect passphrase and tampered ciphertext", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    await assert.rejects(() => store.load("incorrect-passphrase"), /credential_store_unlock_failed/);
    const record = JSON.parse(await readFile(store.filePath, "utf8"));
    record.ciphertext = Buffer.from("tampered").toString("base64");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(store.filePath, JSON.stringify(record), { mode: 0o600 });
    await assert.rejects(() => store.load(passphrase), /credential_store_unlock_failed/);
  });
});

test("rejects short passphrases and invalid credential shapes", async () => {
  await withStore(async (_directory, store) => {
    await assert.rejects(() => store.save(credentials, "short"), /passphrase_too_short/);
    await assert.rejects(() => store.save({ accessToken: "only-one" }, passphrase), /invalid_credentials/);
  });
});

test("clears only the credential file", async () => {
  await withStore(async (directory, store) => {
    await store.save(credentials, passphrase);
    await store.clear();
    await assert.rejects(() => store.load(passphrase), /credential_store_not_found/);
    const files = await import("node:fs/promises").then(({ readdir }) => readdir(join(directory, "private")));
    assert.deepEqual(files, []);
  });
});

test("rejects oversized encrypted credential files before reading them", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(store.filePath, "x".repeat(128 * 1024 + 1), { mode: 0o600 });
    await assert.rejects(() => store.load(passphrase), /credential_store_file_too_large/);
  });
});

test("enforces owner-only permissions on the credential directory", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    const info = await stat(join(store.filePath, ".."));
    assert.equal(info.mode & 0o077, 0);
  });
});

test("repairs permissive credential-file mode before decrypting", async () => {
  await withStore(async (_directory, store) => {
    await store.save(credentials, passphrase);
    const { chmod } = await import("node:fs/promises");
    await chmod(store.filePath, 0o644);
    assert.deepEqual(await store.load(passphrase), credentials);
    const info = await stat(store.filePath);
    assert.equal(info.mode & 0o077, 0);
  });
});
