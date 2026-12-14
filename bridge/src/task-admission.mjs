import { validateTaskEnvelope } from "./task-envelope.mjs";

export async function admitTaskEnvelope(envelope, {
  verification,
  journal,
  taskStore,
  now = Date.now(),
} = {}) {
  if (!journal || typeof journal.consume !== "function") {
    return { accepted: false, reason: "replay_journal_unavailable" };
  }
  if (!taskStore || typeof taskStore.put !== "function") {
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
  if (!replay.accepted) return { accepted: false, reason: replay.reason };

  return { accepted: true, task: verified.task };
}
