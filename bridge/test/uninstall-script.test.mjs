import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, lstat, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/uninstall-termux.sh", import.meta.url));

async function withHome(run) {
  const home = await mkdtemp(join(tmpdir(), "auxqent-uninstall-"));
  try { await run(home); }
  finally { await rm(home, { recursive: true, force: true }); }
}

test("uninstall refuses while a live replay lock cannot be acquired", async () => {
  await withHome(async (home) => {
    const bridge = join(home, ".local", "share", "auxqent-bridge");
    const replay = join(home, ".local", "state", "auxqent-bridge", "replay");
    const fakeBin = join(home, "fake-bin");
    await mkdir(join(bridge, "src"), { recursive: true });
    await mkdir(replay, { recursive: true });
    await mkdir(fakeBin);
    await writeFile(join(bridge, "src", "replay-journal.mjs"), "export {};");
    await writeFile(join(replay, "replay-journal.lock"), '{"pid":123}');
    const fakeNode = join(fakeBin, "node");
    await writeFile(fakeNode, "#!/bin/sh\nexit 1\n");
    await chmod(fakeNode, 0o700);
    const result = spawnSync("sh", [script], {
      input: "REMOVE\n",
      encoding: "utf8",
      env: { ...process.env, HOME: home, PATH: fakeBin + ":" + process.env.PATH },
    });
    assert.equal(result.status, 3);
    assert.match(result.stdout, /Stop the foreground poller/);
    assert.equal(await lstat(bridge).then((info) => info.isDirectory()), true);
  });
});

test("uninstall removes only bridge code and preserves encrypted state", async () => {
  await withHome(async (home) => {
    const bridge = join(home, ".local", "share", "auxqent-bridge");
    const state = join(home, ".local", "state", "auxqent-bridge");
    await mkdir(bridge, { recursive: true });
    await mkdir(state, { recursive: true });
    await writeFile(join(bridge, "marker"), "bridge-code");
    await writeFile(join(state, "credentials.enc"), "encrypted");
    const result = spawnSync("sh", [script], {
      input: "REMOVE\n",
      encoding: "utf8",
      env: { ...process.env, HOME: home },
    });
    assert.equal(result.status, 0);
    await assert.rejects(() => lstat(bridge), { code: "ENOENT" });
    assert.equal(await readFile(join(state, "credentials.enc"), "utf8"), "encrypted");
    assert.match(result.stdout, /Encrypted state is preserved/);
  });
});
