import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const serviceWorker = await readFile(new URL("../src/assets/sw.js.txt", import.meta.url), "utf8");

test("service worker advances the shell cache version to invalidate stale navigation assets", () => {
  assert.match(serviceWorker, /CACHE_NAME\s*=\s*["']xuq-central-command-center-shell-v3["']/);
});

test("service worker revalidates navigation documents instead of serving an old cached page first", () => {
  assert.match(serviceWorker, /request\.mode\s*===\s*["']navigate["'][\s\S]*?fetch\(request,\s*\{\s*cache:\s*["']no-cache["']\s*\}\)/);
});

test("service worker fetches current app JavaScript and styles before falling back to cache", () => {
  const shellHandler = serviceWorker.slice(serviceWorker.indexOf("if (SHELL_URLS.includes"));
  assert.match(shellHandler, /fetch\(new Request\(request,\s*\{\s*cache:\s*["']no-cache["']\s*\}\)\)/);
  assert.ok(shellHandler.indexOf("fetch(new Request") < shellHandler.indexOf("caches.match(request)"));
  assert.match(shellHandler, /\.catch\(async\s*\(\)\s*=>\s*\(await caches\.match\(request\)\)/);
});

test("service worker never intercepts or caches authenticated API requests", () => {
  assert.match(serviceWorker, /url\.pathname\.startsWith\(["']\/api\/["']\)/);
  assert.match(serviceWorker, /request\.method\s*!==\s*["']GET["']/);
  assert.doesNotMatch(serviceWorker, /cache\.put\([^\n]*\/api\//);
});
