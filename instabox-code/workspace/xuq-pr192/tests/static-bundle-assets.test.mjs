import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

test("bundled UI text modules stay in sync with browser assets", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const bundledApp = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const bundledCss = await readFile(new URL("../src/assets/styles.css.txt", import.meta.url), "utf8");
  assert.equal(bundledApp, app);
  assert.equal(bundledCss, css);
});

test("browser interface uses the official product identity", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const workerConfig = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /<title>XûQ Central Command Center<\/title>/);
  assert.match(html, /XûQ Central Command Center/);
  assert.match(workerConfig, /APP_NAME = "XûQ Central Command Center"/);
  assert.match(api, /XûQ Central Command Center/);
  assert.match(app, /xuq-central-command-center-backup\.json/);
  assert.doesNotMatch(app, /xuq-official-command-center-backup\.json/);
  assert.match(app, /xuq-central-command-center-recent/);
  assert.match(app, /xuq-central-command-center-theme/);
});

test("generated Worker artifacts contain only the current official product identity", async () => {
  const generatedDir = new URL("../.generated/", import.meta.url);
  const files = await readdir(generatedDir);
  const htmlFiles = files.filter((name) => name.endsWith("-index.html"));
  assert.equal(htmlFiles.length, 1, "generated directory must not retain old HTML build snapshots");
  const html = await readFile(new URL(htmlFiles[0], generatedDir), "utf8");
  const worker = await readFile(new URL("worker.js", generatedDir), "utf8");
  assert.match(html, /<title>XûQ Central Command Center<\/title>/);
  assert.doesNotMatch(html, /X[ûÛ]Q\s+OFFICIAL\s+COMMAND\s+CENTER/i);
  assert.doesNotMatch(worker, /X[ûÛ]Q\s+OFFICIAL\s+COMMAND\s+CENTER/i);
});

test("browser UI has no external font or stylesheet dependency", async () => {
  const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(css, /@import\s+url\(["']?https?:/i);
  assert.doesNotMatch(html, /<link[^>]+href=["']https?:/i);
});
