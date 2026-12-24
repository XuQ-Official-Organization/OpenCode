import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const root = new URL("../", import.meta.url);
const [html, js, publicJs, css, canonicalCss, apiSource, serviceWorker, workerSource] = await Promise.all([
  readFile(new URL("public/index.html", root), "utf8"),
  readFile(new URL("src/assets/app.js.txt", root), "utf8"),
  readFile(new URL("public/app.js", root), "utf8"),
  readFile(new URL("public/styles.css", root), "utf8"),
  readFile(new URL("src/assets/styles.css.txt", root), "utf8"),
  readFile(new URL("src/api.ts", root), "utf8"),
  readFile(new URL("src/assets/sw.js.txt", root), "utf8"),
  readFile(new URL("src/index.ts", root), "utf8")
]);

test("navigation resets the document scroll position when switching modules", () => {
  const handlerStart = js.indexOf("// Capture navigation clicks before feature initialization");
  const handlerEnd = js.indexOf("const initialGitHubInstall", handlerStart);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart, "early navigation handler exists");
  assert.ok(js.slice(handlerStart, handlerEnd).includes("window.scrollTo(0, 0)"));
  assert.ok(css.includes("html{scroll-behavior:auto}"));
});

test("Universal Command Interface exposes searchable owner-safe navigation and dialog commands", () => {
  const start = js.indexOf("const universalCommandCatalog = [");
  const end = js.indexOf("\n];", start) + 3;
  assert.ok(start >= 0 && end > start, "command catalog exists");
  const catalogContext = {};
  const catalogSource = js.slice(start, end).replace("const universalCommandCatalog =", "globalThis.universalCommandCatalog =");
  new Script(catalogSource, { filename: "universal-command-catalog.js" }).runInNewContext(catalogContext);
  const commands = catalogContext.universalCommandCatalog;
  assert.ok(commands.length >= 25, "module navigation and safe owner actions are discoverable");
  const destinations = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]));
  const elementIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]));
  for (const command of commands) {
    if (command.view) assert.ok(destinations.has(command.view), "command destination exists: " + command.title);
    if (command.button) assert.ok(elementIds.has(command.button.slice(1)), "command target exists: " + command.button);
    assert.ok(["view", "dialog", "theme", "refresh"].includes(command.action), "command action is allowlisted");
  }
  assert.ok(js.includes('rawQuery.startsWith(">")'));
  assert.ok(js.includes("data-command-result="));
  assert.ok(js.includes('const commandResult=event.target.closest("[data-command-result]")'));
  assert.match(html, /type >, or try/);
  assert.doesNotMatch(catalogSource, /execute[-_ ]?(agent|automation|mcp|provider)|deploy|delete|merge/i);
});

test("Universal Command Interface supports keyboard selection without filtering the active module", () => {
  assert.ok(js.includes('querySelector("[data-global-search-result], [data-command-result]")'));
  assert.ok(js.includes('querySelectorAll("[data-global-search-result], [data-command-result]")'));
  assert.ok(js.includes('state.query = event.target.value.trim().startsWith(">") || isNaturalLanguageCommandIntent(event.target.value) ? "" : event.target.value'));
  assert.ok(js.includes('if (command.action === "dialog")'));
  assert.ok(js.includes('if (command.action === "refresh")'));
  assert.ok(js.includes("loadOperations()"));
});

test("Natural-language command intent parsing offers deterministic safe command suggestions", () => {
  const catalogStart = js.indexOf("const universalCommandCatalog = [");
  const catalogEnd = js.indexOf("\n];", catalogStart) + 3;
  const parserStart = js.indexOf("const isNaturalLanguageCommandIntent =", catalogEnd);
  const parserEnd = js.indexOf("\nconst renderGlobalSearch", parserStart);
  assert.ok(catalogStart >= 0 && catalogEnd > catalogStart && parserStart > catalogEnd && parserEnd > parserStart);
  const catalogSource = js.slice(catalogStart, catalogEnd).replace("const universalCommandCatalog =", "globalThis.universalCommandCatalog =");
  const parserSource = js.slice(parserStart, parserEnd) + "\nglobalThis.isNaturalLanguageCommandIntent = isNaturalLanguageCommandIntent; globalThis.matchNaturalLanguageCommands = matchNaturalLanguageCommands;";
  const context = {};
  new Script(catalogSource + "\n" + parserSource, { filename: "natural-language-command-parser.js" }).runInNewContext(context);
  assert.equal(context.isNaturalLanguageCommandIntent("please open tasks"), true);
  assert.equal(context.isNaturalLanguageCommandIntent("search tasks"), false);
  assert.equal(context.matchNaturalLanguageCommands("open task engine")[0].view, "tasks");
  assert.equal(context.matchNaturalLanguageCommands("create a task")[0].button, "#add-task");
  assert.equal(context.matchNaturalLanguageCommands("switch to dark theme")[0].action, "theme");
  assert.equal(context.matchNaturalLanguageCommands("refresh workspace")[0].action, "refresh");
  assert.equal(context.matchNaturalLanguageCommands("delete project").length, 0);
  assert.equal(context.isNaturalLanguageCommandIntent("buksan ang tasks"), true);
  assert.equal(context.matchNaturalLanguageCommands("buksan ang tasks")[0].view, "tasks");
  assert.equal(context.matchNaturalLanguageCommands("gumawa ng task")[0].button, "#add-task");
  assert.equal(context.matchNaturalLanguageCommands("palitan ang theme")[0].action, "theme");
});

test("Analytics historical trend exposes a bounded 7/30/90 day range selector", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="analytics-trend-range"/);
  assert.match(html, /<option value="7">7 days/);
  assert.match(html, /<option value="30">30 days/);
  assert.match(html, /<option value="90" selected>90 days/);
  assert.ok(app.includes('$("#analytics-trend-range")?.addEventListener("change"'));
  assert.ok(app.includes("state.analyticsSnapshots = history.snapshots || []"));
});

test("Command home displays backend-backed bar, donut and historical line charts", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const id of ["command-analytics-status-bar", "command-analytics-status-donut", "command-analytics-history-line"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.ok(app.includes('api("/api/analytics/overview")'));
  assert.ok(app.includes('api("/api/analytics/snapshots")'));
  assert.ok(app.includes('renderAnalyticsCharts(\n      analyticsResult.value.analytics'));
  assert.ok(app.includes('const commandChartTargets ='));
});

test("Emergency Operations consolidates owner-scoped incidents and approvals without automated containment", () => {
  assert.match(html, /data-view="emergency"/);
  assert.match(html, /id="emergency-section"/);
  assert.match(html, /id="emergency-summary"/);
  assert.match(html, /id="emergency-incidents"/);
  assert.match(html, /id="emergency-approvals"/);
  assert.match(html, /Manual owner control only/);
  assert.ok(js.includes('const loadEmergencyOperations = async'));
  assert.ok(js.includes('api("/api/monitoring/overview")'));
  assert.ok(js.includes('api("/api/monitoring/incidents")'));
  assert.ok(js.includes('api("/api/approvals")'));
  assert.ok(js.includes('if (emergency) { loadEmergencyOperations(); return; }'));
  assert.ok(js.includes('emergency: loadEmergencyOperations'));
  assert.ok(js.includes('does not stop services') === false || html.includes('does not stop services'));
});

test("Knowledge freshness report is visible, owner-scoped and review-only", () => {
  assert.match(html, /id="knowledge-freshness-title"/);
  assert.match(html, /id="knowledge-freshness-summary"/);
  assert.match(html, /id="knowledge-freshness-list"/);
  assert.match(html, /Published documents only/);
  assert.ok(js.includes('api("/api/knowledge/freshness")'));
  assert.ok(js.includes("renderKnowledgeFreshness"));
  assert.ok(js.includes('data-knowledge-edit="'));
  assert.ok(js.includes('$("#knowledge-freshness-list").addEventListener("click"'));
});

test("Security view exposes a safe owner-scoped audit CSV export", () => {
  assert.match(html, /id="export-audit-events"/);
  assert.ok(js.includes('fetch("/api/audit-events/export?limit=5000"'));
  assert.ok(js.includes('credentials: "same-origin"'));
  assert.ok(js.includes('link.download = "xuq-security-audit-export.csv"'));
  assert.ok(js.includes("Sensitive metadata fields are excluded"));
});

test("New Task uses an early delegated handler and does not depend on late feature initialization", () => {
  const earlyHandler = js.indexOf('const addTaskButton = target?.closest("#add-task")');
  const stateDeclaration = js.indexOf("const state = {");
  const laterInitializers = js.indexOf('$("#refresh-operations").addEventListener');
  assert.ok(earlyHandler > 0 && earlyHandler < stateDeclaration, "task click delegation is installed before application feature initialization");
  assert.ok(laterInitializers > stateDeclaration, "the normal feature initializer remains later in startup");
  assert.match(js, /form\.reset\(\);[\s\S]*?workspace\.replaceChildren\(new Option\("Unassigned workspace", ""\)\)/);
  assert.match(js, /if \(!dialog\.open\) dialog\.showModal\(\)/);
  assert.match(js, /Task creation is unavailable because the task form could not be initialized/);
  assert.doesNotMatch(js, /\$\("#add-task"\)\.addEventListener\("click"/);
});

test("New Task click opens the real dialog and populates workspace options", () => {
  const start = js.indexOf("(() => {", js.indexOf("// Capture navigation clicks"));
  const end = js.indexOf("\n})();", start) + "\n})();".length;
  assert.ok(start >= 0 && end > start, "early delegated navigation handler is present");
  const handler = js.slice(start, end);
  const listeners = {};
  class FakeElement {}
  class FakeOption {
    constructor(text, value) { this.text = text; this.value = value; }
  }
  const form = { resetCount: 0, reset() { this.resetCount += 1; } };
  const workspace = {
    children: [],
    replaceChildren(...items) { this.children = [...items]; },
    add(item) { this.children.push(item); }
  };
  const dialog = { open: false, showCount: 0, showModal() { this.open = true; this.showCount += 1; } };
  const notice = { textContent: "" };
  const document = {
    addEventListener(type, callback) { listeners[type] = callback; },
    querySelector(selector) {
      return ({ "#task-form": form, "#task-workspace": workspace, "#task-dialog": dialog, "#tasks-notice": notice })[selector] || null;
    }
  };
  const context = { document, Element: FakeElement, Option: FakeOption, window: {}, console: { error() {} } };
  new Script(handler + "\nconst state = { projects: [{ id: 'p1', name: 'Portfolio' }, { id: 'p2', name: 'Operations' }] };").runInNewContext(context);
  const target = new FakeElement();
  target.closest = (selector) => selector === "#add-task" ? target : null;
  const event = {
    target,
    prevented: false,
    stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; }
  };
  listeners.click(event);
  assert.equal(event.prevented, true);
  assert.equal(event.stopped, true);
  assert.equal(form.resetCount, 1);
  assert.equal(workspace.children.length, 3);
  assert.deepEqual(workspace.children.map((item) => [item.text, item.value]), [
    ["Unassigned workspace", ""], ["Portfolio", "p1"], ["Operations", "p2"]
  ]);
  assert.equal(dialog.showCount, 1);
  assert.equal(dialog.open, true);
});

test("New Task reports an actionable error when dialog support is unavailable", () => {
  const start = js.indexOf("(() => {", js.indexOf("// Capture navigation clicks"));
  const end = js.indexOf("\n})();", start) + "\n})();".length;
  const listeners = {};
  class FakeElement {}
  const notice = { textContent: "" };
  const document = {
    addEventListener(type, callback) { listeners[type] = callback; },
    querySelector(selector) {
      if (selector === "#task-form" || selector === "#task-workspace") return {};
      if (selector === "#task-dialog") return {};
      if (selector === "#tasks-notice") return notice;
      return null;
    }
  };
  const target = new FakeElement();
  target.closest = (selector) => selector === "#add-task" ? target : null;
  const context = { document, Element: FakeElement, Option: class {}, window: {}, console: { error() {} } };
  new Script(js.slice(start, end) + "\nconst state = { projects: [] };").runInNewContext(context);
  listeners.click({ target, preventDefault() {}, stopImmediatePropagation() {} });
  assert.match(notice.textContent, /task form could not be initialized/i);
});

test("every ID-addressable browser button has a direct or explicitly delegated interaction binding", () => {
  const buttonIds = [...html.matchAll(/<button\b[^>]*\bid="([^"]+)"[^>]*>/g)].map((match) => match[1]);
  const delegatedBindings = new Map([
    ["add-task", 'const addTaskButton = target?.closest("#add-task")'],
    ["cloudflare-connect-submit", '$("#cloudflare-connect-form").addEventListener("submit"'],
    ["mobile-more-toggle", 'mobileMoreToggle.addEventListener("click"']
  ]);
  const unbound = buttonIds.filter((id) => {
    const direct = js.includes('$("' + "#" + id + '").addEventListener') ||
      js.includes('getElementById("' + id + '").addEventListener') ||
      js.includes('querySelector("' + "#" + id + '").addEventListener');
    return !direct && !js.includes(delegatedBindings.get(id) || "__no_delegated_binding__");
  });
  assert.deepEqual(unbound, [], "Every ID-addressable button must have a click or form-submit binding");
});

test("early navigation recovery includes every operational module, including Emergency Ops", () => {
  const start = js.indexOf("const sections = {");
  const end = js.indexOf("\n  };", start);
  assert.ok(start >= 0 && end > start, "early navigation fallback section map exists");
  const sectionMap = js.slice(start, end);
  assert.match(sectionMap, /emergency:\s*"#emergency-section"/);
});

test("mobile More menu exposes every desktop destination outside the primary tabs", () => {
  const desktopViews = new Set(
    [...html.matchAll(/<button class="nav-item(?: active)?" data-view="([^"]+)"/g)].map((match) => match[1])
  );
  const dialog = html.match(/<dialog id="mobile-more-dialog"[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(dialog, "mobile all-modules dialog exists");
  const mobileViews = new Set([...dialog.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]));
  const expected = [...desktopViews].filter((view) => !["all", "favorites", "recent"].includes(view)).sort();
  assert.deepEqual([...mobileViews].sort(), expected);
});

test("mobile More menu has accessible controls and closes after a destination is selected", () => {
  assert.match(html, /id="mobile-more-toggle"[^>]*aria-haspopup="dialog"[^>]*aria-controls="mobile-more-dialog"[^>]*aria-expanded="false"/);
  assert.match(html, /<dialog id="mobile-more-dialog"[^>]*aria-labelledby="mobile-more-title"/);
  assert.match(js, /mobileMoreToggle\.addEventListener\("click",\s*\(\)\s*=>\s*\{[\s\S]*?mobileMoreDialog\.showModal\(\)/);
  assert.match(js, /mobileMoreDialog\.querySelectorAll\("\[data-view\]"\)[\s\S]*?closeMobileMore/);
  assert.match(js, /mobileMoreDialog\.addEventListener\("close"/);
});

test("mobile More menu receives a compact responsive bottom-sheet layout", () => {
  assert.match(css, /\.mobile-more-dialog\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)[\s\S]*?\.mobile-more-dialog\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*360px\)[\s\S]*?\.mobile-more-grid\s*\{/);
});

test("browser JavaScript source parses without syntax errors", () => {
  assert.doesNotThrow(() => new Script(js, { filename: "src/assets/app.js.txt" }));
});

test("canonical and public stylesheets remain byte-for-byte synchronized", () => {
  assert.equal(canonicalCss, css);
});

test("the More tab indicates when a secondary module is active", () => {
  assert.match(js, /#mobile-more-toggle.*classList\.toggle\("active"/);
  assert.match(css, /\.mobile-nav-item\.active\{color:#c4b5fd;background:#a78bfa18\}/);
});

test("module views hide dashboard-only hero, overview, operations, and portfolio sections", () => {
  assert.match(js, /const portfolioView = \["all", "favorites", "recent"\]\.includes\(view\);/);
  for (const selector of [".hero", ".overview", ".operations-section", ".projects-section"]) {
    assert.ok(js.includes('$(".' + selector.slice(1) + '").hidden = !portfolioView;'), selector + " follows portfolio view visibility");
  }
});

test("every desktop navigation destination has a routed module view", () => {
  const destinations = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]));
  assert.ok(js.includes('const portfolioView = ["all", "favorites", "recent"].includes(view);'));
  for (const destination of destinations) {
    if (["all","favorites","recent"].includes(destination)) continue;
    assert.ok(js.includes('view === "' + destination + '"'), "Missing module route for " + destination);
  }
});

test("every user-facing literal backend route has a browser UI caller", () => {
  const backendRoutes = new Set([...apiSource.matchAll(/path === ["'`]([^"'`]+)["'`]/g)].map((match) => match[1]));
  const browserRoutes = new Set([...js.matchAll(/(?:api|fetch)\(\s*"([^"]+)"/g)].map((match) => match[1].split("?")[0]));
  const internalOrAlias = new Set(["/api/health","/api/github/installations/callback","/api/admin/overview","/api/organization-memberships","/api/organization-context"]);
  const uncovered = [...backendRoutes].filter((path) => !browserRoutes.has(path) && !internalOrAlias.has(path));
  assert.deepEqual(uncovered, []);
});

test("Security exposes accurate current capability boundaries with module links", () => {
  assert.match(html, /id="security-capability-boundaries"/);
  for (const name of ["Task Engine","Organization","GitHub","AI Workforce","Central Agent","Orchestrator","Automation","AI Providers","MCP","Monitoring","Administration","Messenger","Knowledge","AI Offices"]) {
    assert.ok(js.includes('module:"' + name + '"'), "Missing capability boundary for " + name);
  }
  assert.match(js, /schedules and event triggers remain disabled/i);
  assert.match(js, /remote discovery and tool execution are disabled/i);
  assert.match(js, /paid AI and inference are disabled/i);
  const capabilityBlock = js.match(/const capabilityBoundaries=\[([\s\S]*?)\];/)?.[1] || "";
  const navViews = new Set([...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]));
  for (const match of capabilityBlock.matchAll(/view:"([^"]+)"/g)) {
    assert.ok(navViews.has(match[1]), "Capability item links to an existing module: " + match[1]);
  }
  const securityLoader = js.slice(js.indexOf("const loadSecurity ="), js.indexOf('$("#security-section").addEventListener'));
  assert.ok(securityLoader.indexOf("security-capability-boundaries") < securityLoader.indexOf("Promise.allSettled"), "Capability boundaries render before network checks finish");
});

test("Security is a first-class desktop and Android module with a read-only control view", () => {
  assert.match(html, /<button class="nav-item" data-view="security"/);
  const dialog=html.match(/<dialog id="mobile-more-dialog"[\s\S]*?<\/dialog>/)?.[0]||"";
  assert.match(dialog, /data-view="security"/);
  for(const id of ["security-section","security-summary","security-controls","security-actions","security-activity","refresh-security"])assert.match(html,new RegExp('id="'+id+'"'));
  for(const endpoint of ["/api/operations","/api/admin","/api/approvals","/api/provider-connections","/api/mcp","/api/monitoring/overview","/api/audit-events","/api/approval-events"])assert.ok(js.includes(endpoint));
  assert.match(js,/const loadSecurity = async/);
  assert.match(html,/This page is read-only operational visibility/);
});

test("every dynamic backend resource route has a browser workflow caller", () => {
  const prefixes = new Set();
  for (const line of apiSource.split("\n").filter((item) => item.includes("path.match("))) {
    const start = line.indexOf("path.match(") + "path.match(".length;
    let cursor = start;
    while (/\s/.test(line[cursor] || "")) cursor += 1;
    if (line[cursor] !== "/") continue;
    let escaped = false;
    let end = -1;
    for (let index = cursor + 1; index < line.length; index += 1) {
      const character = line[index];
      if (character === "/" && !escaped) { end = index; break; }
      if (character === "\\") escaped = !escaped;
      else escaped = false;
    }
    if (end < 0) continue;
    const pattern = line.slice(cursor + 1, end).replace(/^\^/, "").replaceAll("\\/", "/");
    const prefix = pattern.match(/^\/api(?:\/[A-Za-z0-9_-]+)+\//)?.[0];
    if (prefix) prefixes.add(prefix);
  }
  const compatibilityAliases = new Set(["/api/mcp-servers/"]);
  assert.ok(prefixes.size > 0, "Backend dynamic route inventory must be discovered");
  for (const prefix of prefixes) {
    if (compatibilityAliases.has(prefix)) continue;
    assert.ok(js.includes('api("' + prefix) || js.includes("api('" + prefix) || js.includes("api(\`" + prefix), "Missing browser workflow for " + prefix);
  }
});


test("every static frontend form has a submit workflow handler", () => {
  const formIds = [...html.matchAll(/<form[^>]*id="([^"]+)"/g)].map((match) => match[1]);
  const delegatedGovernanceForms = [...js.matchAll(/\["(agent-version-form|agent-permission-form|agent-trust-form|agent-recovery-form)"(?:,\s*"(?:agent-version-form|agent-permission-form|agent-trust-form|agent-recovery-form)")*\]\.forEach\(governanceForm\)/g)].flatMap((match) => [...match[0].matchAll(/"(agent-[a-z-]+-form)"/g)].map((item) => item[1]));
  const missing = formIds.filter((id) => !js.includes('$("#' + id + '").addEventListener("submit"') && !delegatedGovernanceForms.includes(id));
  assert.deepEqual(missing, []);
});

test("every static frontend button is referenced by an interaction workflow", () => {
  const buttonIds = [...html.matchAll(/<button[^>]*id="([^"]+)"/g)].map((match) => match[1]);
  const missing = buttonIds.filter((id) => !js.includes('$("#' + id + '")'));
  assert.deepEqual(missing, []);
});

test("small-text color tokens meet WCAG AA contrast against the dark workspace", () => {
  const luminance = (hex) => {
    const channels = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255);
    const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (foreground, background) => {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  const background = "#0b0e12";
  const token = css.match(/--subtle:(#[0-9a-f]{6})/i)?.[1];
  assert.ok(token && contrast(token, background) >= 4.5, "subtle text token must meet 4.5:1");
  for (const color of ["#87958c","#85928a","#7f8d85","#8b9991"]) {
    assert.ok(contrast(color, background) >= 4.5, color + " must meet 4.5:1");
  }
});

test("light-theme secondary text meets WCAG AA contrast", () => {
  const luminance = (hex) => {
    const channels = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255);
    const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const contrast = (foreground, background) => {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  const lightBlock = css.match(/\.light\{[^}]+\}/)?.[0] || "";
  const subtle = lightBlock.match(/--subtle:(#[0-9a-f]{6})/i)?.[1];
  assert.ok(subtle && contrast(subtle, "#f1f3ed") >= 4.5, "light subtle text must meet 4.5:1");
  assert.ok(contrast("#536157", "#e8eee4") >= 4.5, "light descriptive text must meet 4.5:1");
  assert.ok(contrast("#637168", "#f8faf5") >= 4.5, "light mobile/footer text must meet 4.5:1");
});

test("all dialogs and form controls expose accessible labels", () => {
  const dialogTags = [...html.matchAll(/<dialog\b[^>]*>/g)].map((match) => match[0]);
  assert.ok(dialogTags.length > 0);
  for (const tag of dialogTags) assert.match(tag, /aria-label=|aria-labelledby=/);
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  for (const match of buttons) {
    const attributes = match[1];
    const visibleText = match[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    assert.ok(visibleText || /\baria-label=|\baria-labelledby=/.test(attributes), "Button needs an accessible name: " + match[0]);
  }
  const controls = [...html.matchAll(/<(input|select|textarea)\b[^>]*>/g)];
  for (const match of controls) {
    const tag = match[0];
    if (/\btype="hidden"/.test(tag)) continue;
    const id = tag.match(/\bid="([^"]+)"/)?.[1];
    const explicit = id && new RegExp('<label[^>]*\\bfor="' + id + '"').test(html);
    const wrapped = html.lastIndexOf("<label", match.index) > html.lastIndexOf("</label>", match.index) && html.indexOf("</label>", match.index) >= 0;
    assert.ok(/\baria-label=|\baria-labelledby=/.test(tag) || explicit || wrapped, "Unlabeled form control: " + tag);
  }
});

test("AI Office and Automation detail loaders bound concurrency and disclose partial failures", () => {
  assert.match(js, /const mapWithConcurrency = async/);
  assert.match(js, /mapWithConcurrency\(state\.aiOffices, 4/);
  assert.match(js, /mapWithConcurrency\(state\.automationWorkflows, 4/);
  assert.match(js, /officeDataIssues \|\| supportingIssues/);
  assert.match(js, /workflowHistoryIssues/);
  assert.match(js, /automationHistoryPartial/);
  assert.match(js, /Promise\.allSettled\(\[/);
});

test("owner command center exposes live, actionable cross-module signals", () => {
  for (const id of ["command-center","command-action-queue","command-platform-pulse","command-recent-activity","refresh-command-center"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const endpoint of ["/api/monitoring/overview","/api/approvals","/api/tasks?limit=100","/api/provider-connections","/api/audit-events"]) {
    assert.ok(js.includes(endpoint), endpoint + " is part of the owner command overview");
  }
  for (const view of ["integrations","approvals","tasks","monitoring"]) {
    assert.match(html, new RegExp('data-command-view="' + view + '"'));
  }
  assert.match(js, /Promise\.allSettled\(/);
  assert.match(js, /operational source\(s\) could not be checked/);
});

test("owner action queue surfaces active incidents and accepted Central Agent intakes", () => {
  assert.ok(js.includes('const activeIncidents = incidentsResult.status === "fulfilled"'));
  assert.ok(js.includes('["open", "acknowledged"].includes(item.status)'));
  assert.ok(js.includes('criticalIncidents ? "CRITICAL INCIDENT" : "OPEN INCIDENT"'));
  assert.ok(js.includes('const centralAgentIntakes = centralAgentResult.status === "fulfilled"'));
  assert.ok(js.includes('item.status === "accepted"'));
  assert.ok(js.includes("No autonomous execution is enabled"));
  assert.ok(js.includes("centralAgentResult,incidentsResult"));
});
test("recent activity sorts invalid timestamps last without a NaN comparator", () => {
  assert.match(js, /const aTime=Date\.parse\(a\.created_at\|\|""\)/);
  assert.match(js, /const bTime=Date\.parse\(b\.created_at\|\|""\)/);
  assert.match(js, /Number\.isFinite\(aTime\)\?aTime:0/);
  assert.match(js, /Number\.isFinite\(bTime\)\?bTime:0/);
  assert.match(js, /return safeBTime-safeATime/);
});

test("recent activity exposes record age and handles missing or invalid timestamps", () => {
  assert.match(js, /const formatActivityAge = \(value\) => \{/);
  assert.match(js, /if \(!value\) return "Timestamp unavailable"/);
  assert.match(js, /if \(!Number\.isFinite\(timestamp\)\) return "Timestamp unavailable"/);
  assert.match(js, /Recorded " \+ minutes \+ "m ago"/);
  assert.match(js, /Recorded " \+ hours \+ "h ago"/);
  assert.match(js, /formatActivityAge\(item\.created_at\)/);
});

test("owner action queue routes each unavailable operational source to its module", () => {
  assert.ok(js.includes("const unavailableOperationalSources = ["));
  for (const source of ["Monitoring overview", "Approval requests", "Task register", "Provider connections", "Central Agent intake", "Monitoring incidents"]) {
    assert.ok(js.includes('label: "' + source + '"'));
  }
  assert.ok(js.includes('state: "CHECK SOURCE"'));
  assert.ok(js.includes("The dashboard cannot confirm its current state."));
});

test("owner command center is the first operational section after the hero", () => {
  const heroIndex = html.indexOf('<section class="hero"');
  const commandIndex = html.indexOf('<section id="command-center"');
  const overviewIndex = html.indexOf('<section class="overview"');
  assert.ok(heroIndex >= 0 && commandIndex > heroIndex && overviewIndex > commandIndex);
});

test("desktop navigation groups all module destinations by operating domain", () => {
  for (const label of ["PORTFOLIO","WORK &amp; ORCHESTRATION","COLLABORATION &amp; KNOWLEDGE","PLATFORMS &amp; AI","OBSERVABILITY &amp; GOVERNANCE"]) {
    assert.ok(html.includes(label), "navigation group exists: " + label);
  }
});

test("global search exposes a cross-module owner-scoped search index", () => {
  for (const endpoint of ["/api/projects","/api/resources?limit=100&offset=0","/api/tasks?limit=100","/api/agents","/api/ai-offices","/api/conversations","/api/knowledge?limit=100","/api/orchestration-plans","/api/automations","/api/monitoring/incidents","/api/approvals","/api/provider-connections","/api/ai-providers","/api/mcp","/api/central-agent/overview","/api/provider-sync-state","/api/audit-events","/api/approval-events","/api/agent-events","/api/monitoring/incidents","/api/providers","/api/task-templates","/api/agent-assignments"]) {
    assert.ok(js.includes(endpoint), "global search includes " + endpoint);
  }
  assert.match(html, /id="global-search-results"/);
  assert.match(html, /Search, type >, or try/);
  assert.match(js, /Promise\.allSettled\(uniquePaths/);
  assert.match(js, /safeGlobalSearchText/);
  assert.match(js, /details_json/);
  assert.match(js, /Results may be incomplete/);
});

test("global search selection preserves the record title as the destination module filter", () => {
  const handler = js.slice(js.indexOf('$("#global-search-results").addEventListener("click"'));
  assert.ok(handler.includes('$("#search").value=item.title;'));
  assert.ok(handler.includes("state.query=item.title;"));
  assert.ok(handler.includes("setView(item.view);"));
  assert.ok(handler.indexOf("state.query=item.title;") < handler.indexOf("setView(item.view);"));
});

test("global search cache refreshes after writes and supports keyboard result navigation", () => {
  assert.match(js, /globalSearchFetchedAt/);
  assert.match(js, /options\.method \|\| "GET"/);
  assert.match(js, /globalSearchIndex = null; state\.globalSearchPromise = null/);
  assert.match(js, /event\.key==="ArrowDown"/);
  assert.match(js, /event\.key==="Enter"/);
  assert.match(js, /event\.key==="Escape"/);
  assert.match(js, /current===0/);
  assert.match(js, /"ArrowUp"/);
});

test("Android More menu mirrors the desktop navigation groups", () => {
  const dialog = html.match(/<dialog id="mobile-more-dialog"[\s\S]*?<\/dialog>/)?.[0] || "";
  for (const label of ["WORK &amp; ORCHESTRATION","COLLABORATION &amp; KNOWLEDGE","PLATFORMS &amp; AI","OBSERVABILITY &amp; GOVERNANCE"]) {
    assert.ok(dialog.includes(label), "mobile navigation group exists: " + label);
  }
  const mobileViews = new Set([...dialog.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]));
  const desktopViews = new Set([...html.matchAll(/<button class="nav-item(?: active)?" data-view="([^"]+)"/g)].map((match) => match[1]));
  const expected = [...desktopViews].filter((view) => !["all","favorites","recent"].includes(view)).sort();
  assert.deepEqual([...mobileViews].sort(), expected);
});

test("command center guides first-run project and provider setup", () => {
  assert.match(js, /Connect your first platform/);
  assert.match(js, /Create your first workspace/);
  assert.match(js, /NOT CONNECTED/);
  assert.match(js, /failedProviderSyncs/);
  assert.match(js, /failedTaskRuns24h/);
  assert.match(js, /action:"new-project"/);
});

test("owner command center is hidden outside portfolio views", () => {
  assert.match(js, /\$\("#command-center"\)\.hidden = !portfolioView;/);
});

test("public browser bundle stays synchronized with its canonical source", () => {
  assert.equal(publicJs, js);
});

test("GitHub App callback feedback runs only after showNotice is initialized", () => {
  const showNoticeIndex = js.indexOf('const showNotice =');
  const callbackIndex = js.indexOf('if (initialGitHubInstall) {');
  assert.ok(showNoticeIndex >= 0, "showNotice declaration exists");
  assert.ok(callbackIndex > showNoticeIndex, "GitHub callback runs after showNotice initialization");
});


test("touch navigation remains visible for narrow and Android desktop-site viewports", () => {
  assert.match(css, /@media\s*\(max-width:900px\),\s*\(pointer:coarse\)\s*\{/);
  assert.match(css, /\.mobile-nav\{[^}]*z-index:1000!important/);
  assert.match(css, /\.mobile-nav-item\{[^}]*min-height:48px/);
  assert.match(css, /\.mobile-module-link\{[^}]*touch-action:manipulation/);
});

test("PWA manifest, standalone metadata, icon and service worker are exposed without caching private APIs", () => {
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(workerSource, /pathname === "\/manifest\.webmanifest"/);
  assert.match(workerSource, /pathname === "\/sw\.js"/);
  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.doesNotMatch(serviceWorker, /cache\.put\([^)]*\/api\//);
  assert.match(js, /serviceWorker\.register\("\/sw\.js"/);
  assert.match(css, /@media\s*\(max-width:900px\),\s*\(pointer:coarse\)\s*\{/);
});

test("desktop sidebar navigation remains scrollable so lower modules stay reachable on short screens", () => {
  assert.match(css, /\.sidebar\{[^}]*min-height:0/);
  assert.match(css, /\.primary-nav\{[^}]*flex:1 1 auto;[^}]*min-height:0;[^}]*overflow-y:auto/);
  assert.match(css, /\.primary-nav\{[^}]*overscroll-behavior:contain/);
  const desktopNav = html.match(/<nav class="primary-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || "";
  for (const view of ["tasks","workforce","central-agent","orchestrator","automation","ai-offices","messenger","knowledge","integrations","ai-providers","mcp","security","monitoring","analytics","approvals","admin"]) {
    assert.match(desktopNav, new RegExp('data-view="' + view + '"'));
  }
});

test("active workspace navigation is exposed to assistive technology", () => {
  assert.match(js, /button\.classList\.toggle\("active", active\);[\s\S]*?button\.setAttribute\("aria-current", "page"\);[\s\S]*?button\.removeAttribute\("aria-current"\)/);
});

test("early sidebar navigation recovers visually when the primary view transition throws", () => {
  assert.match(js, /const showFallbackView = \(\) => \{/);
  assert.match(js, /try \{\s*navigate\(view\);\s*\} catch \(error\) \{[\s\S]*?showFallbackView\(\);/);
  assert.match(js, /showFallbackView\(\);\s*\}\s*const dialog = document\.querySelector\("#mobile-more-dialog"\)/);
  assert.match(js, /const active = item\.dataset\.view === view;[\s\S]*?item\.setAttribute\("aria-current", "page"\);[\s\S]*?item\.removeAttribute\("aria-current"\)/);
  assert.match(js, /const fallbackLoader = window\.__xuqLoadView/);
  assert.match(js, /Promise\.resolve\(fallbackLoader\(view\)\)\.catch/);
  assert.match(js, /The module view is visible, but its data loader did not initialize/);
  assert.match(js, /window\.__xuqLoadView = \(view\) =>/);
  for (const loader of ["loadOrganization","loadGitHubWorkspace","loadTasks","loadWorkforce","loadCentralAgent","loadOrchestrator","loadAutomation","loadAIOffices","loadMessenger","loadKnowledge","loadIntegrations","loadAIProviders","loadMCPRegistry","loadSecurity","loadMonitoring","loadAnalytics","loadApprovals","loadAdmin"]) {
    assert.ok(js.includes(loader), loader + " must be available to the recovery loader");
  }
});

test("every sidebar module has a matching content section and data loader", () => {
  const routes = {
    tasks: ["task-section", "loadTasks"],
    workforce: ["workforce-section", "loadWorkforce"],
    "central-agent": ["central-agent-section", "loadCentralAgent"],
    orchestrator: ["orchestrator-section", "loadOrchestrator"],
    automation: ["automation-section", "loadAutomation"],
    "ai-offices": ["ai-offices-section", "loadAIOffices"],
    messenger: ["messenger-section", "loadMessenger"],
    knowledge: ["knowledge-section", "loadKnowledge"],
    integrations: ["integrations-section", "loadIntegrations"],
    "ai-providers": ["ai-providers-section", "loadAIProviders"],
    mcp: ["mcp-section", "loadMCPRegistry"],
    security: ["security-section", "loadSecurity"],
    monitoring: ["monitoring-section", "loadMonitoring"],
    analytics: ["analytics-section", "loadAnalytics"],
    approvals: ["approvals-section", "loadApprovals"],
    admin: ["admin-section", "loadAdmin"]
  };
  for (const [view, [section, loader]] of Object.entries(routes)) {
    assert.match(html, new RegExp('id="' + section + '"'), view + " must have a content section");
    assert.match(js, new RegExp('if \\(' + (view === "central-agent" ? "centralAgent" : view === "ai-offices" ? "aiOffices" : view === "ai-providers" ? "aiProviders" : view) + '\\) \\{ ' + loader + '\\(\\); return; \\}'), view + " must load its data");
  }
});

test("global search traverses every resource inventory page and reports capped or invalid pagination", () => {
  assert.match(js, /const loadAllGlobalSearchResources = async \(\) =>/);
  assert.match(js, /api\("\/api\/resources\?limit=100&offset=" \+ offset\)/);
  assert.match(js, /result\.next_offset === null \|\| result\.next_offset === undefined/);
  assert.match(js, /next <= offset \|\| next > 10000/);
  assert.match(js, /result\.value\?\.incomplete\s*===\s*true/);
});

test("every static browser button belongs to a registered interaction workflow", () => {
  const buttons = [...html.matchAll(/<button\b([^>]*)>/g)].map((match) => match[1]);
  const unclassified = buttons.filter((attributes) => {
    const hasId = /\bid=/.test(attributes);
    const hasViewRoute = /\bdata-view=|\bdata-command-view=/.test(attributes);
    const submitsForm = /\btype="submit"/.test(attributes);
    const closesDialog = /\bclose-dialog\b/.test(attributes);
    return !hasId && !hasViewRoute && !submitsForm && !closesDialog;
  });
  assert.deepEqual(unclassified, [], "Static buttons without IDs must declare a route, form submission, or dialog-close workflow");
  const staticIds = buttons.map((attributes) => attributes.match(/\bid="([^"]+)"/)?.[1]).filter(Boolean);
  const unreferencedIds = [...new Set(staticIds.filter((id) => !js.includes(id)))];
  assert.deepEqual(unreferencedIds, [], "Every static button ID must be referenced by the browser interaction code");
  assert.match(js, /document\.querySelectorAll\("\.close-dialog"\)/);
  assert.match(js, /document\.addEventListener\("click"[\s\S]*?target\.dataset\.commandView/);
  assert.match(js, /document\.addEventListener\("click"[\s\S]*?new-project/);
});

test("project dialog exposes and persists owner-scoped project dependencies", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="project-dependencies"[^>]*multiple/);
  assert.match(js, /const refreshDependencyOptions/);
  assert.match(js, /api\("\/api\/projects\/".*\/dependencies/);
  assert.match(js, /dependency_ids:dependencyIds/);
  assert.match(html, /Circular dependencies are blocked/);
});

test("Organization is a real desktop and mobile view backed by current owner membership data", () => {
  assert.match(html, /data-view="organization"/);
  assert.match(html, /id="organization-section"/);
  assert.match(html, /id="organization-members"/);
  assert.match(html, /id="organization-roles"/);
  assert.match(js, /organization: "#organization-section"/);
  assert.match(js, /const loadOrganization = async/);
  assert.match(js, /api\("\/api\/admin"\)/);
  assert.match(js, /result\.membership_management_enabled/);
  assert.match(js, /read-only legacy owner-scoped summary/);
  assert.match(js, /Use the active organization selector above to manage canonical tenant members/);
});

test("GitHub has a dedicated desktop and mobile workspace backed by paginated owner-scoped inventory", () => {
  assert.match(html, /data-view="github"/);
  assert.match(html, /id="github-section"/);
  assert.match(html, /id="github-connections"/);
  assert.match(html, /id="github-repositories"/);
  assert.match(js, /github: "#github-section"/);
  assert.match(js, /const loadGitHubWorkspace = async/);
  assert.match(js, /api\("\/api\/resources\?provider=github&type=repository&limit=100&offset="/);
  assert.match(js, /data-github-discover="repository"/);
  assert.match(js, /inventoryComplete/);
});

test("GitHub repository review exposes Dependabot and CodeQL alerts as read-only insights", () => {
  assert.match(js, /data-github-insight="dependabot_alerts"/);
  assert.match(js, /data-github-insight="code_scanning_alerts"/);
  assert.match(js, /Code scanning/);
  assert.match(js, /GitHub dependency security alerts/);
  assert.match(js, /firstPatchedVersion/);
  assert.match(js, /ruleDescription/);
  assert.match(js, /severity\.toUpperCase\(\)/);
});

test("Cloudflare storage discovery is reachable from the provider connection UI", () => {
  assert.match(js, /data-discover="r2_bucket"/);
  assert.match(js, /data-discover="kv_namespace"/);
  assert.match(js, /Discover R2 buckets/);
  assert.match(js, /Discover Workers KV/);
  assert.match(js, /r2_bucket:"R2 buckets"/);
  assert.match(js, /kv_namespace:"Workers KV namespaces"/);
  assert.equal(publicJs, js, "published browser bundle matches the canonical source asset");
});

test("Analytics page exposes the provider connection stacked chart from its existing overview contract", () => {
  assert.match(html, /id="analytics-provider-stacked-bar"/);
  assert.ok(js.includes("renderProviderConnectionStackedChart(state.analytics);"));
  assert.ok(js.includes("connectionsByProvider"));
});


test("Provider connection dialog close listener does not access its later lexical binding during startup", async () => {
  const source = await readFile(new URL("../src/assets/app.js.txt", import.meta.url), "utf8");
  const served = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  for (const app of [source, served]) {
    const listener = app.indexOf('$("#provider-connect-dialog").addEventListener("close"');
    const declaration = app.indexOf('const projectDialog = $("#project-dialog"), shortcutDialog = $("#shortcut-dialog"), providerDialog = $("#provider-connect-dialog")');
    assert.ok(listener >= 0, "provider dialog close listener binds through its DOM selector");
    assert.ok(declaration > listener, "listener registration does not read providerDialog before initialization");
    assert.doesNotMatch(app, /providerDialog\.addEventListener\("close"/);
  }
});


test("Automation performance analytics is reachable, owner-scoped, read-only and rendered in the Automation workspace", () => {
  assert.match(html, /id="automation-analytics-title"/);
  assert.match(html, /id="automation-analytics"/);
  assert.match(html, /id="automation-analytics-trend"/);
  assert.match(html, /id="automation-analytics-risk"/);
  assert.ok(js.includes('api("/api/automations/analytics?days=30")'));
  assert.ok(apiSource.includes('path === "/api/automations/analytics"'));
  assert.ok(apiSource.includes("getAutomationPerformanceAnalytics(env, ownerId, requestedDays)"));
  assert.ok(js.includes("data-analyze-automation-dependencies"));
  assert.ok(js.includes("data-check-automation-schedules"));
  assert.match(html, /Execution disabled · Triggers disabled/);
  assert.equal(publicJs, js, "published browser bundle matches the canonical source asset");
});
