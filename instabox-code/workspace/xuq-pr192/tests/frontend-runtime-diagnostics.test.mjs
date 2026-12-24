import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
const marker = "// Capture navigation clicks before feature initialization";
const startupBlock = source.slice(0, source.indexOf(marker));

function harness() {
  const listeners = new Map();
  const status = { hidden: true, dataset: {}, textContent: "" };
  const window = {
    location: { href: "https://example.workers.dev/" },
    addEventListener(type, listener) { listeners.set(type, listener); }
  };
  runInNewContext(startupBlock, {
    window,
    document: { getElementById: () => status },
    URL,
    console: { error() {} }
  });
  return { listeners, status, window };
}

test("runtime errors expose message and source location without query strings", () => {
  const { listeners, status, window } = harness();
  listeners.get("error")({
    type: "error",
    target: window,
    message: "Cannot read properties of null",
    filename: "https://example.workers.dev/app.js?session=do-not-show#fragment",
    lineno: 218,
    colno: 9,
    error: new TypeError("Cannot read properties of null")
  });
  assert.equal(status.hidden, false);
  assert.equal(status.dataset.state, "error");
  assert.match(status.textContent, /Cannot read properties of null/);
  assert.match(status.textContent, /\/app\.js:218:9/);
  assert.doesNotMatch(status.textContent, /do-not-show|fragment/);
});

test("unhandled promise rejections expose the rejection reason", () => {
  const { listeners, status } = harness();
  listeners.get("unhandledrejection")({
    type: "unhandledrejection",
    reason: new Error("Workspace bootstrap request failed")
  });
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /Unhandled promise rejection/);
  assert.match(status.textContent, /Workspace bootstrap request failed/);
});

test("unrelated image and stylesheet load errors do not mask app startup", () => {
  const { listeners, status } = harness();
  listeners.get("error")({
    type: "error",
    target: { tagName: "IMG", src: "https://example.workers.dev/missing.png" },
    message: ""
  });
  assert.equal(status.hidden, true);
  assert.equal(status.textContent, "");
});
