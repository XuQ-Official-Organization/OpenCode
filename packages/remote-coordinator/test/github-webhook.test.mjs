// GitHub webhook processor tests (WS-03/WS-10): real HMAC-SHA256
// verification, replay dedup with TTL, bounded payloads, ping handling,
// handler-failure retry semantics, and a real loopback HTTP integration.
// No webhook is registered on any real GitHub App (G3-gated) — LEVEL 2/3-local.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import {
  createGitHubWebhookProcessor,
  createGitHubWebhookHttpHandler,
  verifyGitHubSignature,
} from "../src/adapters/github-webhook.mjs";

const SECRET = "whsec-test-secret-value";
const sign = (body) => `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;

function delivery(bodyObj, { event = "push", id = "d-1", sig } = {}) {
  const payload = Buffer.from(JSON.stringify(bodyObj));
  return {
    headers: {
      "x-hub-signature-256": sig ?? sign(payload),
      "x-github-delivery": id,
      "x-github-event": event,
    },
    payload,
  };
}

test("valid signature: onEvent invoked once with parsed payload; secret never in result", async () => {
  const events = [];
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: (e) => events.push(e) });
  const r = await p.process(delivery({ ref: "refs/heads/main", n: 1 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "push");
  assert.equal(events[0].deliveryId, "d-1");
  assert.equal(events[0].payload.ref, "refs/heads/main");
  assert.ok(!JSON.stringify(r).includes(SECRET));
});

test("bad/missing/malformed signatures -> 401, onEvent never called, no throw", async () => {
  let calls = 0;
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: () => { calls++; } });
  const payload = Buffer.from('{"a":1}');
  const bads = [
    undefined,
    "",
    "sha256=short",
    `sha256=${"z".repeat(64)}`,
    `sha1=${createHmac("sha256", SECRET).update(payload).digest("hex")}`,
    `sha256=${createHmac("sha256", "wrong-secret").update(payload).digest("hex")}`,
    sign(Buffer.from('{"a":2}')), // signature for different body (tamper)
  ];
  for (const signature of bads) {
    const r = await p.process({ headers: { "x-hub-signature-256": signature, "x-github-delivery": "d-x", "x-github-event": "push" }, payload });
    assert.equal(r.status, 401, String(signature).slice(0, 30));
    assert.equal(r.body.reason, "bad-signature");
  }
  assert.equal(calls, 0);
});

test("verifyGitHubSignature: string and Uint8Array payloads; malformed never throws", () => {
  const body = Buffer.from('{"ok":true}');
  assert.equal(verifyGitHubSignature({ secret: SECRET, payload: body, signature: sign(body) }), true);
  assert.equal(verifyGitHubSignature({ secret: SECRET, payload: body.toString("utf8"), signature: sign(body) }), true);
  assert.equal(verifyGitHubSignature({ secret: SECRET, payload: new Uint8Array(body), signature: sign(body) }), true);
  assert.equal(verifyGitHubSignature({ secret: "", payload: body, signature: sign(body) }), false);
  assert.equal(verifyGitHubSignature({ secret: SECRET, payload: 42, signature: sign(body) }), false);
  assert.equal(verifyGitHubSignature({ secret: SECRET, payload: body, signature: null }), false);
  assert.equal(verifyGitHubSignature(), false);
});

test("duplicate delivery id -> duplicate:true without second onEvent; expires after window", async () => {
  let now = 1_000_000;
  let calls = 0;
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: () => { calls++; }, replayWindowMs: 1000, now: () => now });
  const d = delivery({ x: 1 }, { id: "dup-1" });
  const r1 = await p.process(d);
  assert.equal(r1.status, 200);
  assert.equal(r1.body.duplicate, undefined);
  const r2 = await p.process(d);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.duplicate, true);
  assert.equal(calls, 1);
  now += 1001; // past the replay window
  const r3 = await p.process(d);
  assert.equal(r3.status, 200);
  assert.equal(r3.body.duplicate, undefined);
  assert.equal(calls, 2);
});

test("handler failure -> 500, delivery NOT recorded (GitHub redelivery can succeed)", async () => {
  let calls = 0;
  const p = createGitHubWebhookProcessor({
    secret: SECRET,
    onEvent: () => { calls++; if (calls === 1) throw new Error(`boom ${SECRET}`); },
  });
  const d = delivery({ x: 2 }, { id: "retry-1" });
  const r1 = await p.process(d);
  assert.equal(r1.status, 500);
  assert.equal(r1.body.reason, "handler-failed");
  assert.ok(!JSON.stringify(r1).includes(SECRET));
  assert.ok(!JSON.stringify(r1).includes("boom"));
  const r2 = await p.process(d);
  assert.equal(r2.status, 200);
  assert.equal(calls, 2);
  const r3 = await p.process(d);
  assert.equal(r3.body.duplicate, true);
  assert.equal(calls, 2);
});

test("ping -> pong without onEvent, but signature still required", async () => {
  let calls = 0;
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: () => { calls++; } });
  const ok = await p.process(delivery({ zen: "hi" }, { event: "ping", id: "ping-1" }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.pong, true);
  const bad = await p.process({ ...delivery({ zen: "hi" }, { event: "ping", id: "ping-2" }), headers: { "x-github-delivery": "ping-2", "x-github-event": "ping" } });
  assert.equal(bad.status, 401);
  assert.equal(calls, 0);
});

test("malformed JSON (valid signature) -> 400; missing delivery/event -> 400", async () => {
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: () => {} });
  const raw = Buffer.from("{not json");
  const r1 = await p.process({ headers: { "x-hub-signature-256": sign(raw), "x-github-delivery": "j-1", "x-github-event": "push" }, payload: raw });
  assert.equal(r1.status, 400);
  assert.equal(r1.body.reason, "malformed-json");
  const noDelivery = delivery({ a: 1 });
  delete noDelivery.headers["x-github-delivery"];
  assert.equal((await p.process(noDelivery)).status, 400);
  const noEvent = delivery({ a: 1 }, { id: "e-1" });
  delete noEvent.headers["x-github-event"];
  assert.equal((await p.process(noEvent)).status, 400);
});

test("oversize payload -> 413 before handler; constructor fails closed without secret", async () => {
  let calls = 0;
  const p = createGitHubWebhookProcessor({ secret: SECRET, maxBytes: 16, onEvent: () => { calls++; } });
  const r = await p.process(delivery({ data: "x".repeat(100) }));
  assert.equal(r.status, 413);
  assert.equal(calls, 0);
  assert.throws(() => createGitHubWebhookProcessor({}), /fail closed/);
  assert.throws(() => createGitHubWebhookProcessor({ secret: "" }), /fail closed/);
  assert.throws(() => createGitHubWebhookProcessor({ secret: SECRET, maxBytes: 0 }), /maxBytes/);
  assert.throws(() => createGitHubWebhookProcessor({ secret: SECRET, onEvent: "nope" }), /onEvent/);
});

test("seen-set is bounded: oldest deliveries evicted beyond the cap", async () => {
  const p = createGitHubWebhookProcessor({ secret: SECRET, maxSeenDeliveries: 3, onEvent: () => {} });
  for (let i = 0; i < 5; i++) {
    const r = await p.process(delivery({ i }, { id: `cap-${i}` }));
    assert.equal(r.status, 200);
  }
  assert.ok(p.seenDeliveryCount() <= 3);
  // cap-0 was evicted, so its redelivery is processed again (not duplicate).
  const again = await p.process(delivery({ i: 0 }, { id: "cap-0" }));
  assert.equal(again.body.duplicate, undefined);
});

test("header lookup is case-insensitive and accepts Headers-like get()", async () => {
  const p = createGitHubWebhookProcessor({ secret: SECRET, onEvent: () => {} });
  const payload = Buffer.from('{"a":1}');
  const lower = await p.process({
    headers: { "X-Hub-Signature-256": sign(payload), "X-GitHub-Delivery": "case-1", "X-GitHub-Event": "push" },
    payload,
  });
  assert.equal(lower.status, 200);
  const h = new Headers({ "x-hub-signature-256": sign(payload), "x-github-delivery": "case-2", "x-github-event": "push" });
  const viaGet = await p.process({ headers: h, payload });
  assert.equal(viaGet.status, 200);
});

test("HTTP adapter over real loopback: POST verifies, GET -> 405, oversize streamed -> 413", async (t) => {
  const events = [];
  const processor = createGitHubWebhookProcessor({ secret: SECRET, maxBytes: 64, onEvent: (e) => events.push(e) });
  const server = createServer(createGitHubWebhookHttpHandler(processor, { maxBytes: 64 }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}/webhook`;
  const d = delivery({ ref: "refs/heads/dev" }, { id: "http-1" });
  const res = await fetch(base, { method: "POST", headers: d.headers, body: d.payload });
  assert.equal(res.status, 200);
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.ref, "refs/heads/dev");
  const get = await fetch(base, { method: "GET" });
  assert.equal(get.status, 405);
  const big = delivery({ data: "y".repeat(500) }, { id: "http-big" });
  const over = await fetch(base, { method: "POST", headers: big.headers, body: big.payload });
  assert.equal(over.status, 413);
  assert.equal(events.length, 1);
  const badSig = await fetch(base, { method: "POST", headers: { "x-github-delivery": "http-2", "x-github-event": "push" }, body: Buffer.from("{}") });
  assert.equal(badSig.status, 401);
});
