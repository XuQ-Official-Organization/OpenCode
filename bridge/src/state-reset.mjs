import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { lstat, unlink, realpath } from "node:fs/promises";
import { ReplayJournal } from "./replay-journal.mjs";
import { join } from "node:path";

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
  try {
    for (const file of [paths.credentialFile, paths.taskFile]) {
      try {
        const info = await lstat(file);
        if (info.isDirectory() || info.isSymbolicLink()) throw new Error("bridge_state_reset_file_unsafe");
        await unlink(file);
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }

    const journalStatePath = join(paths.replayDirectory, "replay-journal.json");
    try {
      const info = await lstat(journalStatePath);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("bridge_state_reset_replay_file_unsafe");
      await unlink(journalStatePath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  } finally {
    // Keep the replay lock until all state files are gone. Leave the empty directory in place
    // so a new poller can safely create a fresh lock after close without a directory-removal race.
    await journal.close();
  }

  return { reset: true, configPreserved: true, githubAuthorizationRevoked: false };
}
