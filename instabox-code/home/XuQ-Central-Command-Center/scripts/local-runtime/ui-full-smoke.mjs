// Full-view authenticated Playwright smoke: every one of the 20 navigation
// views opens, becomes visible and raises no uncaught JS errors. Complements
// ui-phase3-smoke.mjs (block-level wiring for Phase 3) with view-level
// coverage across the whole app.
// Requires: wrangler dev on $BASE, owner session in .session.env (fresh —
// run scripts/local-runtime/touch.sh first), playwright-core and /usr/bin/chromium.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const env = Object.fromEntries(readFileSync(new URL("./.session.env", import.meta.url), "utf8")
  .split("\n").filter(Boolean).map((l) => [l.split("=")[0], l.split("=").slice(1).join("=")]));
const BASE = env.base || "http://127.0.0.1:8791";
const OUT = "/data/tmp/opencode/ui-evidence";
mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};

// view -> section element id (tasks maps to the singular task-section)
const VIEWS = {
  tasks: "task-section",
  workforce: "workforce-section",
  "central-agent": "central-agent-section",
  "ai-offices": "ai-offices-section",
  messenger: "messenger-section",
  automation: "automation-section",
  "ai-providers": "ai-providers-section",
  mcp: "mcp-section",
  knowledge: "knowledge-section",
  orchestrator: "orchestrator-section",
  analytics: "analytics-section",
  emergency: "emergency-section",
  monitoring: "monitoring-section",
  github: "github-section",
  organization: "organization-section",
  integrations: "integrations-section",
  approvals: "approvals-section",
  notifications: "notifications-section",
  security: "security-section",
  admin: "admin-section"
};

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
try {
  const ctx = await browser.newContext();
  await ctx.addCookies([{
    name: "xuq_cloudflare_session", value: env.owner_session,
    url: BASE, httpOnly: true, secure: false, sameSite: "Lax"
  }]);
  const page = await ctx.newPage();
  let currentView = "shell";
  const jsErrors = [];
  page.on("pageerror", (err) => jsErrors.push({ view: currentView, error: String(err) }));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  check("authenticated app shell loads", /XûQ|Command/i.test(await page.title()));

  for (const [view, sectionId] of Object.entries(VIEWS)) {
    currentView = view;
    const errorsBefore = jsErrors.length;
    const nav = page.locator(`[data-view="${view}"]`).first();
    if (!(await nav.count())) { check(`${view} navigation destination`, false, "not found"); continue; }
    await nav.click();
    await page.waitForTimeout(1300);
    const section = page.locator(`#${sectionId}`);
    const visible = await section.isVisible().catch(() => false);
    check(`${view} view section visible`, visible, `#${sectionId}`);
    const freshErrors = jsErrors.slice(errorsBefore);
    check(`${view} view loads without uncaught JS errors`, freshErrors.length === 0, freshErrors.map((e) => e.error).slice(0, 2).join(" | "));
    await page.screenshot({ path: `${OUT}/full-${view}.png`, fullPage: false });
  }

  // Mobile viewport sanity: the sidebar hides <=640px and a fixed bottom
  // mobile-nav takes over; navigate through it.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const mobileNavVisible = await page.locator(".mobile-nav").isVisible().catch(() => false);
  check("mobile bottom nav appears at 390px", mobileNavVisible);
  try {
    currentView = "mobile-integrations";
    await page.locator('.mobile-nav-item[data-view="integrations"]').first().click({ timeout: 8000 });
    await page.waitForTimeout(1200);
    check("mobile viewport navigates to integrations view", await page.locator("#integrations-section").isVisible().catch(() => false));
  } catch (err) {
    check("mobile viewport navigates to integrations view", false, String(err).slice(0, 120));
  }
  await page.screenshot({ path: `${OUT}/full-mobile-integrations.png` });

  await ctx.close();
} finally {
  await browser.close();
}
console.log(`ui-full-smoke: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);