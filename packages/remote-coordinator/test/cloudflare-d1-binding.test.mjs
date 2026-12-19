import test from "node:test";
import assert from "node:assert/strict";
import { createCloudflareD1BindingAdapter } from "../src/adapters/cloudflare-d1-binding.mjs";

function fakeBinding() {
  const calls = [];
  const binding = {
    prepare(sql) {
      calls.push(["prepare", sql]);
      return {
        bind(...params) {
          calls.push(["bind", params]);
          return {
            async all() {
              calls.push(["all"]);
              return { results: [{ ok: 1 }], meta: { changes: 0 } };
            },
            async run() {
              calls.push(["run"]);
              return { results: [], meta: { changes: 1 } };
            },
          };
        },
        async all() { return { results: [], meta: { changes: 0 } }; },
        async run() { return { results: [], meta: { changes: 1 } }; },
      };
    },
    async batch(statements) {
      calls.push(["batch", statements.length]);
      return statements.map((_, i) => ({ results: [], meta: { changes: i + 1 } }));
    },
  };
  return { binding, calls };
}

test("native D1 adapter maps SELECT to all() and writes to run()", async () => {
  const { binding, calls } = fakeBinding();
  const adapter = createCloudflareD1BindingAdapter(binding);
  const read = await adapter.query("SELECT * FROM writer_epoch WHERE id=?", [1]);
  const write = await adapter.query("UPDATE writer_epoch SET epoch=? WHERE id=?", [2, 1]);
  assert.deepEqual(read.results, [{ ok: 1 }]);
  assert.equal(read.meta.changes, 0);
  assert.equal(write.meta.changes, 1);
  assert.ok(calls.some((c) => c[0] === "all"));
  assert.ok(calls.some((c) => c[0] === "run"));
  assert.ok(calls.some((c) => c[0] === "bind" && c[1].join(",") === "1"));
});

test("native D1 adapter maps D1Ledger batch statements to prepared statements atomically", async () => {
  const { binding, calls } = fakeBinding();
  const adapter = createCloudflareD1BindingAdapter(binding);
  const result = await adapter.batch([
    { sql: "INSERT INTO workers(worker_id) VALUES(?)", params: ["w1"] },
    { sql: "INSERT INTO audit_log(event) VALUES(?)", params: ["worker.enroll"] },
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[0].meta.changes, 1);
  assert.equal(result[1].meta.changes, 2);
  assert.ok(calls.some((c) => c[0] === "batch" && c[1] === 2));
});

test("native D1 adapter rejects malformed bindings and empty batches", async () => {
  assert.throws(() => createCloudflareD1BindingAdapter({}), /prepare\(\) and batch/);
  const adapter = createCloudflareD1BindingAdapter(fakeBinding().binding);
  await assert.rejects(() => adapter.batch([]), /non-empty/);
  await assert.rejects(() => adapter.query("", []), /non-empty/);
});
