import assert from "node:assert/strict";
import test from "node:test";
import { resolveWorkspaceSelection } from "../src/workspace-discovery.mjs";

// Regression coverage for the live Termux failure: the OpenCode server runs
// under runit, so its default location is the service directory
// (.../var/service/opencode), which is not a Git repository. The guided
// setup previously confirmed that directory and then failed with
// workspace_origin_remote_unavailable. An explicit checkout must win.
test("explicit absolute workspace wins over the detected server default", () => {
  assert.equal(
    resolveWorkspaceSelection({
      detectedDirectory: "/data/data/com.termux/files/usr/var/service/opencode",
      requestedDirectory: "/data/data/com.termux/files/home/work/OpenCode",
    }),
    "/data/data/com.termux/files/home/work/OpenCode",
  );
});

test("empty requested workspace falls back to the detected directory", () => {
  assert.equal(
    resolveWorkspaceSelection({
      detectedDirectory: "/data/data/com.termux/files/home/work/OpenCode",
      requestedDirectory: "  ",
    }),
    "/data/data/com.termux/files/home/work/OpenCode",
  );
  assert.equal(
    resolveWorkspaceSelection({
      detectedDirectory: "/data/data/com.termux/files/home/work/OpenCode",
    }),
    "/data/data/com.termux/files/home/work/OpenCode",
  );
});

test("relative or NUL-containing requested workspace is rejected", () => {
  for (const requestedDirectory of ["work/OpenCode", "../OpenCode", "OpenCode\0evil"]) {
    assert.throws(
      () => resolveWorkspaceSelection({ detectedDirectory: "/srv/repo", requestedDirectory }),
      /workspace_directory_must_be_absolute/,
    );
  }
});

test("missing or invalid detected workspace fails closed", () => {
  for (const detectedDirectory of [undefined, null, "", "relative/path", 42]) {
    assert.throws(
      () => resolveWorkspaceSelection({ detectedDirectory, requestedDirectory: "" }),
      /workspace_detection_failed/,
    );
  }
});
