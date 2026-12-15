import { isAbsolute } from "node:path";

/**
 * Resolve which workspace directory the guided `configure` flow should verify.
 *
 * The OpenCode server reports a *default* location (its own process working
 * directory). When the server is run as a system service that default is the
 * service directory (e.g. a runit `var/service/opencode` directory), which is
 * not a Git checkout at all. Task sessions are created with an explicit
 * `location.directory`, so the bridge workspace does not have to be the
 * server default: the user may explicitly select a directory instead.
 *
 * This helper only chooses and shape-validates the candidate. Repository
 * identity is still established separately by `verifyWorkspaceRepository`
 * (exact GitHub `origin` match) and by asking the server to resolve the
 * candidate location. Nothing here weakens either check.
 */
export function resolveWorkspaceSelection({ detectedDirectory, requestedDirectory } = {}) {
  const requested = typeof requestedDirectory === "string" ? requestedDirectory.trim() : "";
  if (requested) {
    if (requested.includes("\0") || !isAbsolute(requested)) {
      throw new Error("workspace_directory_must_be_absolute");
    }
    return requested;
  }
  if (typeof detectedDirectory !== "string" || !detectedDirectory.trim() ||
      detectedDirectory.includes("\0") || !isAbsolute(detectedDirectory)) {
    throw new Error("workspace_detection_failed");
  }
  return detectedDirectory.trim();
}
