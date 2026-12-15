import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplayJournal } from "../src/replay-journal.mjs";
import { resetBridgeState } from "../src/state-reset.mjs";

const confirmation = "RESET ENCRYPTED BRIDGE STATE";

async function withState(run) {
  const homeDirectory = await mkdtemp(join(tmpdir(), "auxqent-reset-"));
  const state = join(homeDirectory, ".local", "state", "auxqent-bridge");
  const paths = {
    credentialFile: join(state, "credentials.enc"),
    taskFile: join(state, "tasks.enc"),
    replayDirectory: join(state, "replay"),
  };
  await mkdir(state, { recursive: true, mode: 0o700 });
  try { await run({ homeDirectory, state, paths }); }
  finally { await rm(homeDirectory, { recursive: true, force: true }); }
}

test("requires the exact destructive confirmation phrase", async () => {
  await withState(async ({ homeDirectory, paths }) => {
    await writeFile(paths.taskFile, "preserve");
    await assert.rejects(
      () => resetBridgeState(paths, { homeDirectory, confirmation: "yes" }),
      /bridge_state_reset_confirmation_required/,
    );
    assert.equal(await readFile(paths.taskFile, "utf8"), "preserve");
  });
});

test("resets only encrypted state and preserves config outside the state directory", async () => {
  await withState(async ({ homeDirectory, state, paths }) => {
    const configPath = join(homeDirectory, ".config", "auxqent-bridge", "config.json");
    await mkdir(join(homeDirectory, ".config", "auxqent-bridge"), { recursive: true });
    await writeFile(configPath, '{"keep":true}');
    await writeFile(paths.credentialFile, "encrypted credentials");
    await writeFile(paths.taskFile, "encrypted tasks");
    const journal = await ReplayJournal.open(paths.replayDirectory);
    await journal.consume({
      id: "task_000000000010",
      nonce: "nonce_0000000000010",
      expiresAt: 5000,
    }, 1000);
    await journal.close();

    const result = await resetBridgeState(paths, { homeDirectory, confirmation });
    assert.deepEqual(result, {
      reset: true,
      configPreserved: true,
      githubAuthorizationRevoked: false,
    });
    await assert.rejects(() => lstat(paths.credentialFile), { code: "ENOENT" });
    await assert.rejects(() => lstat(paths.taskFile), { code: "ENOENT" });
    assert.equal(await lstat(paths.replayDirectory).then((info) => info.isDirectory()), true);
    await assert.rejects(() => lstat(join(paths.replayDirectory, "replay-journal.json")), { code: "ENOENT" });
    await assert.rejects(() => lstat(join(paths.replayDirectory, "replay-journal.lock")), { code: "ENOENT" });
    assert.equal(await readFile(configPath, "utf8"), '{"keep":true}');
    assert.equal(await lstat(state).then((info) => info.isDirectory()), true);
  });
});

test("refuses to reset while the foreground poller owns the replay lock", async () => {
  await withState(async ({ homeDirectory, paths }) => {
    const journal = await ReplayJournal.open(paths.replayDirectory);
    await assert.rejects(
      () => resetBridgeState(paths, { homeDirectory, confirmation }),
      /already in use|lock/i,
    );
    await journal.close();
  });
});

test("refuses state directories redirected outside the Termux home", async () => {
  const homeDirectory = await mkdtemp(join(tmpdir(), "auxqent-reset-home-"));
  const outside = await mkdtemp(join(tmpdir(), "auxqent-reset-outside-"));
  try {
    const local = join(homeDirectory, ".local", "state");
    await mkdir(local, { recursive: true });
    const state = join(local, "auxqent-bridge");
    const { symlink } = await import("node:fs/promises");
    await symlink(outside, state, "dir");
    const paths = {
      credentialFile: join(state, "credentials.enc"),
      taskFile: join(state, "tasks.enc"),
      replayDirectory: join(state, "replay"),
    };
    await assert.rejects(
      () => resetBridgeState(paths, { homeDirectory, confirmation }),
      /directory_unsafe/,
    );
    assert.equal(await lstat(outside).then((info) => info.isDirectory()), true);
  } finally {
    await rm(homeDirectory, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
