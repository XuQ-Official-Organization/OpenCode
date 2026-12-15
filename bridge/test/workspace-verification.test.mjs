import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyWorkspaceRepository } from "../src/workspace-verification.mjs";

const repository = "XuQ-Official-Organization/OpenCode";

async function withDirectory(run) {
  const directory = await mkdtemp(join(tmpdir(), "auxqent-workspace-"));
  try { await run(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test("verifies HTTPS GitHub origin for the exact expected repository", async () => {
  await withDirectory(async (directory) => {
    let args;
    const result = await verifyWorkspaceRepository(directory, repository, {
      execFileImpl: async (command, argv, options) => {
        args = { command, argv, options };
        return { stdout: "https://github.com/XuQ-Official-Organization/OpenCode.git\n" };
      },
    });
    assert.deepEqual(result, { verified: true, repository });
    assert.equal(args.command, "git");
    assert.deepEqual(args.argv, ["-C", directory, "remote", "get-url", "origin"]);
    assert.equal(args.options.timeout, 5000);
  });
});

test("accepts the equivalent SSH GitHub origin", async () => {
  await withDirectory(async (directory) => {
    const result = await verifyWorkspaceRepository(directory, repository, {
      execFileImpl: async () => ({ stdout: "git@github.com:XuQ-Official-Organization/OpenCode.git\n" }),
    });
    assert.equal(result.verified, true);
  });
});

test("rejects a different GitHub repository", async () => {
  await withDirectory(async (directory) => {
    await assert.rejects(
      () => verifyWorkspaceRepository(directory, repository, {
        execFileImpl: async () => ({ stdout: "https://github.com/other-org/other-repo.git\n" }),
      }),
      /workspace_origin_repository_mismatch/,
    );
  });
});

test("rejects non-GitHub remotes and ambiguous origin output", async () => {
  await withDirectory(async (directory) => {
    await assert.rejects(
      () => verifyWorkspaceRepository(directory, repository, {
        execFileImpl: async () => ({ stdout: "https://example.com/repo.git\n" }),
      }),
      /workspace_origin_not_github/,
    );
    await assert.rejects(
      () => verifyWorkspaceRepository(directory, repository, {
        execFileImpl: async () => ({ stdout: "https://github.com/org/repo.git\nhttps://github.com/org/repo.git\n" }),
      }),
      /workspace_origin_ambiguous/,
    );
  });
});

test("reports missing Git without invoking a shell", async () => {
  await withDirectory(async (directory) => {
    await assert.rejects(
      () => verifyWorkspaceRepository(directory, repository, {
        execFileImpl: async () => { throw Object.assign(new Error("missing"), { code: "ENOENT" }); },
      }),
      /workspace_git_not_installed/,
    );
  });
});

test("rejects invalid workspace paths before invoking Git", async () => {
  let calls = 0;
  await assert.rejects(
    () => verifyWorkspaceRepository("relative/path", repository, {
      execFileImpl: async () => { calls += 1; return { stdout: "" }; },
    }),
    /workspace_directory_must_be_absolute/,
  );
  assert.equal(calls, 0);
});
