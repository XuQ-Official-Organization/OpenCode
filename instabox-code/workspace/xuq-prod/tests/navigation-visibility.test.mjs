import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const stylesheet = readFileSync(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8");

test("HTML hidden attribute always hides module sections despite component display rules", () => {
  assert.match(stylesheet, /(?:^|\n)\s*\[hidden\]\s*\{\s*display\s*:\s*none\s*!important\s*;?\s*\}/);
});


test("navigation uses an early delegated click handler and exposes the application router", () => {
  const app = readFileSync(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const delegatedHandler = app.indexOf('document.addEventListener("click"');
  const appInitialization = app.indexOf("const initialGitHubInstall");
  const routerExport = app.indexOf("window.__xuqNavigateView = setView;");
  assert.notEqual(delegatedHandler, -1);
  assert.ok(delegatedHandler < appInitialization, "navigation delegation must be installed before app initialization");
  assert.notEqual(routerExport, -1);
  assert.ok(routerExport > delegatedHandler, "the delegated handler must call the initialized router when available");
  assert.match(app, /event\.stopImmediatePropagation\(\)/);
  assert.match(app, /mobile-more-dialog/);
});

test("service worker shell cache is versioned to evict stale navigation assets", () => {
  const worker = readFileSync(new URL("../src/assets/sw.js.txt", import.meta.url), "utf8");
  assert.match(worker, /xuq-central-command-center-shell-v3/);
});
