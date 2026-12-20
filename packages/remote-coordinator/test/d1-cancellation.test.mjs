import test from "node:test";
import assert from "node:assert/strict";
import { createD1Adapter } from "../src/adapters/cloudflare-d1.mjs";
import { D1Ledger } from "../src/adapters/d1-ledger.mjs";

test("D1 writer-authority read forwards cancellation to the HTTP request", async () => {
  let requestSignal = null;
  const adapter = createD1Adapter({
    accountId: "a".repeat(32),
    databaseId: "00000000-0000-4000-8000-000000000001",
    apiToken: "test-token-that-is-not-a-real-secret",
    fetchImpl: async (_url, options) => {
      requestSignal = options.signal;
      return new Promise((_, reject) => {
        options.signal.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
    },
  });
  const ledger = new D1Ledger(adapter);
  const controller = new AbortController();
  const pending = ledger.getWriterAuthority(Date.now(), { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error?.kind === "NETWORK");
  assert.equal(requestSignal.aborted, true);
});
