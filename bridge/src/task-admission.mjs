import { validateTaskEnvelope } from "./task-envelope.mjs";

export async function admitTaskEnvelope(envelope, {
  verification,
  journal,
  taskStore,
  now = Date.now(),
} = {}) {
  if (!journal || typeof journal.consume !== "function" || typeof journal.hasTaskId !== "function") {
    return { accepted: false, reason: "replay_journal_unavailable" };
  }
  if (!taskStore || typeof taskStore.put !== "function" ||
      typeof taskStore.get !== "function" || typeof taskStore.transition !== "function") {
    return { accepted: false, reason: "task_store_unavailable" };
  }

  const verified = validateTaskEnvelope(envelope, {
    ...verification,
    now,
  });
  if (!verified.ok) return { accepted: false, reason: verified.reason };

  try {
    await taskStore.put(verified.task, now);
  } catch {
    return { accepted: false, reason: "task_store_write_failed" };
  }

  let replay;
  try {
    replay = await journal.consume({
      id: verified.task.id,
      nonce: envelope.nonce,
      expiresAt: verified.task.expiresAt,
    }, now);
  } catch {
    return { accepted: false, reason: "replay_journal_write_failed" };
  }

  const alreadyRecorded = !replay.accepted &&
    replay.reason === "replay_detected" &&
    journal.hasTaskId(verified.task.id, now);
  if (!replay.accepted && !alreadyRecorded) {
    if (typeof taskStore.removeStaged === "function") {
      try { await taskStore.removeStaged(verified.task.id); } catch {}
    }
    return { accepted: false, reason: replay.reason || "replay_journal_rejected" };
  }

  try {
    const stored = taskStore.get(verified.task.id);
    if (!stored) return { accepted: false, reason: "task_store_record_missing" };
    if (stored.state === "staged") {
      await taskStore.transition(verified.task.id, "received", {}, now);
    }
  } catch {
    return { accepted: false, reason: "task_store_finalize_failed" };
  }

  if (alreadyRecorded) return { accepted: false, reason: "replay_detected" };
  return { accepted: true, task: verified.task };
}
