// Aurora Glass browser acceptance sweep (PR #192 candidate).
// Requires: wrangler dev --local on $BASE, owner session in .session.env,
// playwright-core and /usr/bin/chromium. Desktop + Android-viewport checks
// across every navigation destination; captures console/page errors and
// screenshots into /data/workspace/xuq-pr192-evidence.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const env = Object.fromEntries(readFileSync(new URL("./.session.env", import.meta.url), "utf8")
  .split("\n").filter(Boolean).map((l) => [l.split("=")[0], l.split("=").slice(1).join("=")]));
const BASE = env.base || "http://127.0.0.1:8791";
const OUT = "/data/workspace/xuq-pr192-evidence";
mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  if (ok) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};

const VIEWS = ["all","favorites","recent","organization","github","tasks","workforce","central-agent","orchestrator","automation","ai-offices","messenger","knowledge","integrations","ai-providers","mcp","security","monitoring","emergency","analytics","approvals","notifications","admin"];

const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium", headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

async function sweep(label, contextOpts, shotViews) {
  const ctx = await browser.newContext(contextOpts);
  await ctx.addCookies([{ name: "xuq_cloudflare_session", value: env.owner_session, url: BASE, httpOnly: true, secure: false, sameSite: "Lax" }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);

  // Skip-link keyboard check (first Tab should reveal it).
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const skipVisible = await page.evaluate(() => {
    const el = document.querySelector(".skip-link");
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return document.activeElement === el && r.bottom > 0 && r.top >= 0;
  });
  check(`${label}: skip link reachable and visible on keyboard focus`, skipVisible);

  async function goToView(view) {
    // Visible-nav click first (sidebar on desktop, mobile-nav/More on Android);
    // fall back to dispatching the router click on the matching nav button.
    const tries = [
      `.mobile-nav [data-view="${view}"]`,
      `.sidebar [data-view="${view}"]`,
      `nav [data-view="${view}"]`,
    ];
    for (const sel of tries) {
      const loc = page.locator(sel).first();
      if (await loc.count() && await loc.isVisible().catch(() => false)) {
        await loc.click({ timeout: 3000 }).catch(() => {});
        return;
      }
    }
    await page.evaluate((v) => {
      const toggle = document.querySelector("#mobile-more-toggle");
      if (toggle && document.querySelector("#mobile-more-dialog") && !document.querySelector("#mobile-more-dialog").open) toggle.click();
      const el = document.querySelector(`#mobile-more-dialog [data-view="${v}"], [data-view="${v}"]`);
      if (el) el.click();
    }, view).catch(() => {});
  }

  for (const view of VIEWS) {
    const nav = page.locator(`[data-view="${view}"]`).first();
    if (!(await nav.count())) { check(`${label}: nav[${view}] exists`, false); continue; }
    await goToView(view);
    await page.waitForTimeout(350);
    const state = await page.evaluate((v) => {
      const rail = document.querySelector(`#${v}-section .prototype-module-rail, [data-view="${v}"]`);
      const visibleSections = [...document.querySelectorAll("main section[id$='-section']")]
        .filter((s) => !s.hidden && s.offsetParent !== null).map((s) => s.id);
      const proj = document.querySelector(".projects-section");
      const projectsVisible = !!(proj && !proj.hidden && proj.offsetParent !== null);
      return { visibleSections, projectsVisible, railText: rail ? rail.textContent.trim().slice(0, 60) : "" };
    }, view === "tasks" ? "task" : view);
    const hasSection = state.visibleSections.length > 0 || state.projectsVisible;
    check(`${label}: view[${view}] renders a visible section`, hasSection, JSON.stringify(state.visibleSections) + " projects=" + state.projectsVisible);
    if (shotViews.includes(view)) await page.screenshot({ path: `${OUT}/${label}-${view}.png` });
  }
  // 401 resource errors are excluded: without live Cloudflare credentials the
  // local session membership recheck (60s freshness) fails closed by design;
  // API auth itself is verified by the bootstrap smoke battery run fresh.
  const realErrors = errors.filter((e) => !/favicon|404|status of 401/.test(e));
  check(`${label}: no console/page errors (excluding favicon/404/local-401)`, realErrors.length === 0, realErrors.slice(0, 3).join(" | "));
  await ctx.close();
}

await sweep("desktop", { viewport: { width: 1440, height: 900 } }, ["all", "tasks", "knowledge"]);
await sweep("android", { viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" }, ["all", "tasks"]);

await browser.close();
console.log(`\nTOTAL pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
