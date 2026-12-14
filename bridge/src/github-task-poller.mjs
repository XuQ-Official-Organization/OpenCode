function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("poller_aborted"));
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener("abort", abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new Error("poller_aborted"));
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export class GitHubTaskPoller {
  constructor({
    inbox,
    baseIntervalMs = 30_000,
    maxBackoffMs = 15 * 60_000,
    maxPagesPerCycle = 5,
    sleepImpl = abortableSleep,
    onError = () => {},
    onCycle = () => {},
  }) {
    if (!inbox || typeof inbox.pollOnce !== "function") throw new Error("task_poller_inbox_required");
    if (!Number.isSafeInteger(baseIntervalMs) || baseIntervalMs < 1000 ||
        !Number.isSafeInteger(maxBackoffMs) || maxBackoffMs < baseIntervalMs ||
        !Number.isSafeInteger(maxPagesPerCycle) || maxPagesPerCycle < 1 || maxPagesPerCycle > 20) {
      throw new Error("task_poller_configuration_invalid");
    }
    this.inbox = inbox;
    this.baseIntervalMs = baseIntervalMs;
    this.maxBackoffMs = maxBackoffMs;
    this.maxPagesPerCycle = maxPagesPerCycle;
    this.sleepImpl = sleepImpl;
    this.onError = onError;
    this.onCycle = onCycle;
  }

  async pollAll() {
    const results = [];
    for (let page = 1; page <= this.maxPagesPerCycle; page += 1) {
      const pageResults = await this.inbox.pollOnce(page);
      results.push(...pageResults);
      if (pageResults.length === 0) break;
    }
    return results;
  }

  async run({ signal } = {}) {
    let failures = 0;
    while (!signal?.aborted) {
      try {
        const results = await this.pollAll();
        failures = 0;
        const received = results.filter((item) =>
          ["received", "already_received", "received_ack_pending"].includes(item?.status)
        ).length;
        const rejected = results.filter((item) => item?.status === "rejected").length;
        await this.onCycle({ received, rejected, scanned: results.length });
        await this.sleepImpl(this.baseIntervalMs, signal);
      } catch (error) {
        if (signal?.aborted || error?.message === "poller_aborted") break;
        failures += 1;
        const exponential = Math.min(this.maxBackoffMs, this.baseIntervalMs * (2 ** Math.min(failures, 10)));
        const retryAfter = Number.isSafeInteger(error?.retryAfterSeconds) && error.retryAfterSeconds > 0
          ? error.retryAfterSeconds * 1000
          : 0;
        const waitMs = Math.min(this.maxBackoffMs, Math.max(exponential, retryAfter));
        await this.onError({
          code: typeof error?.code === "string" ? error.code : "task_poll_failed",
          retryInMs: waitMs,
        });
        try {
          await this.sleepImpl(waitMs, signal);
        } catch (sleepError) {
          if (signal?.aborted || sleepError?.message === "poller_aborted") break;
          throw sleepError;
        }
      }
    }
    return { stopped: true };
  }
}
