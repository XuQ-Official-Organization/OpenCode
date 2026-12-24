import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const publicApp = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const sourceApp = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");

test("persisted theme is restored before browser theme color is synchronized", () => {
  const restoreTheme = 'if (readMigratedPreference("theme") === "light") document.body.classList.add("light");';
  const restoreIndex = publicApp.indexOf(restoreTheme);
  assert.notEqual(restoreIndex, -1, "saved theme restoration must remain present");

  const initialSyncIndex = publicApp.indexOf("syncThemeColor();", restoreIndex);
  assert.notEqual(initialSyncIndex, -1, "initial browser theme color sync must follow saved theme restoration");
  assert.ok(initialSyncIndex > restoreIndex, "browser chrome must use the restored theme on first load");

  const themeToggleIndex = publicApp.indexOf('$("#theme-toggle").addEventListener("click"');
  assert.notEqual(themeToggleIndex, -1, "theme toggle handler must remain wired");
  assert.ok(publicApp.indexOf("syncThemeColor();", themeToggleIndex) < restoreIndex,
    "interactive theme changes must continue synchronizing browser chrome");
});

test("canonical and public browser application assets remain byte-for-byte synchronized", () => {
  assert.equal(sourceApp, publicApp);
});
