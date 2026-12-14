import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { lstat, unlink, rm, realpath } from "node:fs/promises";
import { ReplayJournal } from "./replay-journal.mjs";

const CONFIRMATION = "RESET ENCRYPTED BRIDGE STATE";

function isInside(parent, target) {
  const rel = relative(resolve(parent), resolve(target));
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
}

export async function resetBridgeState(paths, {
  homeDirectory,
  confirmation,
} = {}) {
  if (confirmation !== CONFIRMATION) throw new Error("bridge_state_reset_confirmation_required");
  if (typeof homeDirectory !== "string" || !isAbsolute(homeDirectory)) {
    throw new Error("bridge_state_reset_home_invalid");
  }

  const stateDirectory = dirname(paths.taskFile);
  const targets = [paths.credentialFile, paths.taskFile, paths.replayDirectory];
  for (const target of targets) {
    if (typeof target !== "string" || !isInside(homeDirectory, target)) {
      throw new Error("bridge_state_reset_path_outside_home");
    }
  }
  if (!isInside(stateDirectory, paths.replayDirectory)) {
    throw new Error("bridge_state_reset_replay_path_invalid");
  }

  let realHome;
  let realState;
  try {
    const info = await lstat(stateDirectory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("bridge_state_reset_directory_unsafe");
    realHome = await realpath(homeDirectory);
    realState = await realpath(stateDirectory);
    if (!isInside(realHome, realState)) throw new Error("bridge_state_reset_directory_outside_home");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    // No state exists yet; there is nothing to reset.
    return { reset: false, reason: "bridge_state_not_found" };
  }

  // Acquire the same exclusive journal lock used by the poller. A live poller blocks reset;
  // a stale lock is recovered by ReplayJournal.open before the state is removed.
  try {
    const replayInfo = await lstat(paths.replayDirectory);
    if (!replayInfo.isDirectory() || replayInfo.isSymbolicLink()) {
      throw new Error("bridge_state_reset_replay_directory_unsafe");
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const journal = await ReplayJournal.open(paths.replayDirectory);
  await journal.close();
  const realReplay = await realpath(paths.replayDirectory);
  if (!isInside(realState, realReplay)) throw new Error("bridge_state_reset_replay_path_outside_state");

  for (const file of [paths.credentialFile, paths.taskFile]) {
    try {
      const info = await lstat(file);
      if (info.isDirectory() || info.isSymbolicLink()) throw new Error("bridge_state_reset_file_unsafe");
      await unlink(file);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }

  try {
    const info = await lstat(paths.replayDirectory);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("bridge_state_reset_replay_directory_unsafe");
    await rm(paths.replayDirectory, { recursive: true, force: false });
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  return { reset: true, configPreserved: true, githubAuthorizationRevoked: false };
}
