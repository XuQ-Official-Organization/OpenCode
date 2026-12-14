import { validateTaskEnvelope } from "./task-envelope.mjs";

export async function admitTaskEnvelope(envelope, {
  verification,
  journal,
  now = Date.now(),
} = {}) {
  if (!journal || typeof journal.consume !== "function") {
    return { accepted: false, reason: "replay_journal_unavailable" };
  }

  const verified = validateTaskEnvelope(envelope, {
    ...verification,
    now,
  });
  if (!verified.ok) return { accepted: false, reason: verified.reason };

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
