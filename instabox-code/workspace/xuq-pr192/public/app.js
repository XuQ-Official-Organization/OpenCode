// Surface fatal browser startup failures with a safe, actionable diagnostic.
// Keep query strings and fragments out of the displayed location because they may
// contain transient authentication or provider state.
(() => {
  const safePath = (value) => {
    if (!value) return "";
    try { return new URL(value, window.location.href).pathname; }
    catch { return String(value).split(/[?#]/, 1)[0].slice(0, 180); }
  };
  const report = (event, rejectionReason) => {
    const target = event?.target;
    if (event?.type === "error" && target !== window &&
        target?.tagName !== "SCRIPT") return;

    const status = document.getElementById("frontend-runtime-status");
    if (!status) return;

    const reason = rejectionReason ?? event?.error ?? null;
    const detail = typeof reason === "string"
      ? reason
      : reason?.message || event?.message || "";
    const location = safePath(event?.filename || target?.src || "");
    const line = Number(event?.lineno || 0);
    const column = Number(event?.colno || 0);
    const position = location
      ? location + (line ? ":" + line + (column ? ":" + column : "") : "")
      : "";
    const diagnostic = [
      event?.type === "unhandledrejection" ? "Unhandled promise rejection" : "Browser runtime error",
      detail ? String(detail).replace(/\s+/g, " ").slice(0, 240) : "",
      position
    ].filter(Boolean).join(" · ");

    status.hidden = false;
    status.dataset.state = "error";
    status.dataset.errorSource = event?.type || "unknown";
    status.textContent = "The workspace interface encountered a browser error and could not finish starting. Reload this page. If the issue continues, share this diagnostic with the workspace maintainer. Diagnostic: " + diagnostic;
    console.error("[XûQ Central Command Center] Frontend startup failure:", diagnostic, reason || "");
  };
  window.addEventListener("error", (event) => report(event), true);
  window.addEventListener("unhandledrejection", (event) => report(event, event.reason));
})();
 
// Capture navigation clicks before feature initialization so a later startup error
// cannot leave every sidebar and mobile navigation control inert.
(() => {
  const sections = {
    organization: "#organization-section",
    github: "#github-section",
    integrations: "#integrations-section",
    approvals: "#approvals-section",
    notifications: "#notifications-section",
    tasks: "#task-section",
    workforce: "#workforce-section",
    orchestrator: "#orchestrator-section",
    analytics: "#analytics-section",
    monitoring: "#monitoring-section",
    emergency: "#emergency-section",
    knowledge: "#knowledge-section",
    "central-agent": "#central-agent-section",
    "ai-offices": "#ai-offices-section",
    messenger: "#messenger-section",
    automation: "#automation-section",
    "ai-providers": "#ai-providers-section",
    mcp: "#mcp-section",
    admin: "#admin-section",
    security: "#security-section"
  };
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const addTaskButton = target?.closest("#add-task");
    if (addTaskButton) {
      // Keep this critical owner action available even if a later feature
      // initializer fails before its module-specific handlers are registered.
      event.preventDefault();
      event.stopImmediatePropagation();
      const form = document.querySelector("#task-form");
      const workspace = document.querySelector("#task-workspace");
      const dialog = document.querySelector("#task-dialog");
      if (!form || !workspace || !dialog || typeof dialog.showModal !== "function") {
        const notice = document.querySelector("#tasks-notice");
        if (notice) notice.textContent = "Task creation is unavailable because the task form could not be initialized.";
        return;
      }
      form.reset();
      workspace.replaceChildren(new Option("Unassigned workspace", ""));
      for (const project of state.projects) {
        const option = new Option(String(project.name || "Untitled workspace"), String(project.id));
        workspace.add(option);
      }
      if (!dialog.open) dialog.showModal();
      return;
    }

    const button = target?.closest("button[data-view]") || null;
    if (!button) return;
    const view = button.dataset.view;
    // Every module opens at its own top-level context instead of inheriting the
    // previous view's document scroll position.
    window.scrollTo(0, 0);
    const navigate = window.__xuqNavigateView;
    const showFallbackView = () => {
      // Keep navigation usable if the main view transition throws during recovery.
      const portfolio = ["all", "favorites", "recent"].includes(view);
      try { state.view = view; } catch { /* The shell may recover before feature state initializes. */ }
      for (const selector of [".hero", "#command-center", ".overview", ".operations-section", ".projects-section"]) {
        const element = document.querySelector(selector);
        if (element) element.hidden = !portfolio;
      }
      for (const [key, selector] of Object.entries(sections)) {
        const element = document.querySelector(selector);
        if (element) element.hidden = key !== view;
      }
      document.querySelectorAll("button[data-view]").forEach((item) => {
        const active = item.dataset.view === view;
        item.classList.toggle("active", active);
        if (active) item.setAttribute("aria-current", "page");
        else item.removeAttribute("aria-current");
      });
      const fallbackLoader = window.__xuqLoadView;
      if (typeof fallbackLoader === "function") {
        try {
          Promise.resolve(fallbackLoader(view)).catch((error) => {
            console.error("Fallback navigation could not load module data.", error);
            const notice = document.querySelector("#notice");
            if (notice) notice.textContent = "The module opened, but its data could not be loaded. Refresh the workspace and try again.";
          });
        } catch (error) {
          console.error("Fallback navigation could not start module data loading.", error);
          const notice = document.querySelector("#notice");
          if (notice) notice.textContent = "The module opened, but its data could not be loaded. Refresh the workspace and try again.";
        }
      } else {
        const notice = document.querySelector("#notice");
        if (notice) notice.textContent = "The module view is visible, but its data loader did not initialize. Reload the workspace to restore module data and actions.";
      }
    };
    if (typeof navigate === "function") {
      event.preventDefault();
      event.stopImmediatePropagation();
      try {
        navigate(view);
      } catch (error) {
        console.error("Primary navigation failed; using the recovery view.", error);
        showFallbackView();
      }
    } else {
      showFallbackView();
    }
    const dialog = document.querySelector("#mobile-more-dialog");
    if (dialog?.open) dialog.close();
    document.querySelector("#mobile-more-toggle")?.setAttribute("aria-expanded", "false");
  }, true);
})();
const initialGitHubInstall = new URLSearchParams(window.location.search).get("github_install");
const readMigratedPreference = (name) => {
  const currentKey = "xuq-central-command-center-" + name;
  const legacyKey = ["xuq", "nexus", name].join("-");
  let value = localStorage.getItem(currentKey);
  if (value === null) {
    value = localStorage.getItem(legacyKey);
    if (value !== null) {
      localStorage.setItem(currentKey, value);
      localStorage.removeItem(legacyKey);
    }
  }
  return value;
};
const safeRecent = () => {
  try { const value = JSON.parse(readMigratedPreference("recent") || "[]"); return Array.isArray(value) ? value.filter((item) => typeof item === "string") : []; }
  catch { return []; }
};
const safeCollapsed = () => { try { const value=JSON.parse(localStorage.getItem("xuq-central-command-center-collapsed") || "{}"); return value && typeof value === "object" && !Array.isArray(value) ? value : {}; } catch { return {}; } };
const state = { projects: [], tasks: [], taskTemplates: [], centralAgent: null, aiOffices: [], aiOfficeData: {}, aiOfficeHandoffs: [], aiOfficeAgents: [], aiOfficeTasks: [], aiOfficeKnowledge: [], aiOfficePlans: [], conversations: [], messengerAgents: [], messengerTasks: [], messengerOffices: [], messengerPlans: [], selectedConversationId: null, activeConversation: null, automationWorkflows: [], automationRuns: {}, automationVersions: {}, aiProviders: null, mcpRegistry: null, adminData: null, agents: [], agentAssignments: [], agentEvents: [], agentEventOffset: 0, agentEventsHasMore: false, orchestrationPlans: [], analytics: null, analyticsSnapshots: [], monitoring: null, knowledge: [], view: "all", query: "", category: "", environment: "", kind: "", status: "", recent: safeRecent(), collapsed: safeCollapsed(), integrationData: null, approvalData: null, notifications: [], notificationUnreadCount: 0, announcements: [], canManageAnnouncements: false, editingAnnouncementId: null, resourceOffset: 0, pendingProviderToken: "", pendingProviderKey: "cloudflare", commandOverview: null, globalSearchIndex: null, globalSearchPromise: null, globalSearchFetchedAt: 0, pendingBackupV2Restore: null, githubPullRequests: null };
const $ = (selector) => document.querySelector(selector);
const grid = $("#project-grid");
const notice = $("#notice");
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[char]);
const safeHttpUrl = (value) => {
  try {
    const url = new URL(String(value ?? ""));
    return ["https:", "http:"].includes(url.protocol) && url.hostname && !url.username && !url.password
      ? url.href
      : null;
  } catch { return null; }
};
const githubSignOut = $("#github-sign-out");
if (githubSignOut) $("#github-sign-out").addEventListener("click", async () => {
  githubSignOut.disabled = true;
  try {
    await fetch("/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    });
  } finally {
    setWorkspaceAuthState("signed-out");
    window.location.assign("/");
  }
});

const setWorkspaceAuthState = (status, message = "") => {
  const links = [$("#cloudflare-sign-in"), $("#github-sign-in")].filter(Boolean);
  const signOut = $("#github-sign-out");
  const label = $("#workspace-auth-status");
  const authenticated = status === "authenticated" || status === "restricted";
  links.forEach((link) => { link.hidden = authenticated; });
  if (signOut) signOut.hidden = !authenticated;
  const labels = {
    checking: "Checking sign-in…",
    authenticated: "Signed in",
    restricted: "Signed in · Access restricted",
    "signed-out": "Not signed in",
    unknown: "Sign-in status unavailable"
  };
  if (label) label.textContent = message || labels[status] || labels.unknown;
  const controls = $("#workspace-auth-actions");
  if (controls) controls.dataset.state = status;
};
const setFrontendRuntimeStatus = (message = "", stateName = "info") => {
  const status = $("#frontend-runtime-status");
  if (!status) return;
  status.textContent = message;
  status.dataset.state = stateName;
  status.hidden = !message;
};
const api = async (path, options = {}) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, {
      ...options,
      credentials: "same-origin",
      cache: options.cache || "no-store",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) }
    });
    if (response.redirected) {
      setWorkspaceAuthState("signed-out");
      throw new Error("This request was redirected to a sign-in page. Complete workspace sign-in, then retry.");
    }
    if (response.status === 401) {
      setWorkspaceAuthState("signed-out");
      throw new Error("Your sign-in session is not available to this request. Sign in again, then retry.");
    }
    if (response.status === 403) setWorkspaceAuthState("authenticated");
    const raw = await response.text();
    let data = {};
    let invalidPayload = false;
    if (raw) {
      try { data = JSON.parse(raw); }
      catch {
        invalidPayload = true;
        data = { error: response.ok
          ? "The server returned a non-JSON response where workspace data was expected."
          : "The server returned an unexpected response (HTTP " + response.status + ")." };
      }
    }
    if (!response.ok || invalidPayload) {
      if (invalidPayload) setWorkspaceAuthState("unknown");
      throw new Error(data.error || "The request could not be completed (HTTP " + response.status + ").");
    }
    if (!["GET","HEAD"].includes(String(options.method || "GET").toUpperCase())) { state.globalSearchIndex = null; state.globalSearchPromise = null; state.globalSearchFetchedAt = 0; }
    setWorkspaceAuthState("authenticated");
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Workspace API request timed out after 15 seconds. Retry after checking your connection.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
};
const showNotice = (message = "") => { notice.textContent = message; };
if (initialGitHubInstall) {
  showNotice(initialGitHubInstall === "connected" ? "GitHub App installed and organization connected. Run a health check and discover its repositories." : initialGitHubInstall === "cancelled" ? "GitHub App installation was cancelled." : "GitHub App installation could not be completed. Confirm the App setup URL and required Worker configuration, then retry.");
  history.replaceState({}, "", window.location.pathname + window.location.hash);
}
const initialAuthResult = new URLSearchParams(window.location.search).get("auth");
const authResultMessages = {
  cancelled: "GitHub sign-in was cancelled. You can retry when ready.",
  invalid_state: "GitHub sign-in could not be verified because the security state did not match. Start sign-in again.",
  expired: "The GitHub sign-in attempt expired before it could be completed. Start sign-in again.",
  upstream_error: "GitHub could not complete the sign-in request. Retry in a moment.",
  denied: "GitHub verified the account, but it is not an active Owner of XuQ-Official-Organization. Use an eligible organization Owner account.",
  unavailable: "GitHub sign-in could not complete because a required workspace service or configuration was unavailable. Retry; if it persists, share this message with the maintainer."
};
if (initialAuthResult && Object.hasOwn(authResultMessages, initialAuthResult)) {
  showNotice(authResultMessages[initialAuthResult]);
  history.replaceState({}, "", window.location.pathname + window.location.hash);
}
const remember = (id) => {
  state.recent = [id, ...state.recent.filter((item) => item !== id)].slice(0, 30);
  localStorage.setItem("xuq-central-command-center-recent", JSON.stringify(state.recent));
};
const allShortcuts = () => state.projects.flatMap((project) => project.shortcuts || []);
const updateOverview = () => {
  const shortcuts = allShortcuts();
  $("#count-projects").textContent = state.projects.length;
  $("#count-shortcuts").textContent = shortcuts.length;
  $("#count-favorites").textContent = shortcuts.filter((item) => item.favorite).length;
  $("#count-recent").textContent = state.recent.filter((id) => shortcuts.some((item) => item.id === id)).length;
  $("#nav-project-count").textContent = state.projects.length;
  const count = (predicate) => state.projects.filter(predicate).length;
  $("#count-businesses").textContent = count((item) => item.kind === "business");
  $("#count-workspaces").textContent = count((item) => !item.kind || item.kind === "project");
  $("#count-systems").textContent = count((item) => item.kind === "system");
  $("#count-active").textContent = count((item) => (item.status || "active") === "active");
  $("#count-paused").textContent = count((item) => item.status === "paused");
  $("#count-archived").textContent = count((item) => item.status === "archived");
};
const loadOperations = async () => {
  const panel = $("#operations-panel");
  try {
    const data = await api("/api/operations");
    const service = (label, status, detail) => '<div class="operation-status"><span class="operation-indicator '+(status==="operational"||status==="healthy"?"good":"attention")+'"></span><div><strong>'+escapeHtml(label)+'</strong><small>'+escapeHtml(detail)+'</small></div><span class="operation-state">'+escapeHtml(status.toUpperCase())+'</span></div>';
    panel.innerHTML = [
      service("Application", data.application.status, data.application.name),
      service("D1 database", data.database.status, "Authenticated database connectivity"),
      service("Workspace integrity", data.integrity.status, data.integrity.ownership_violations+" ownership violations · "+data.integrity.hierarchy_cycles+" hierarchy cycles"),
      '<div class="operation-metrics"><div><span>Workspaces</span><strong>'+escapeHtml(data.portfolio.workspaces)+'</strong></div><div><span>Resources</span><strong>'+escapeHtml(data.portfolio.shortcuts)+'</strong></div><div><span>Active</span><strong>'+escapeHtml(data.portfolio.active)+'</strong></div><div><span>Paused</span><strong>'+escapeHtml(data.portfolio.paused)+'</strong></div><div><span>Archived</span><strong>'+escapeHtml(data.portfolio.archived)+'</strong></div></div>'
    ].join("");
    $("#operations-checked").textContent = "Last checked: "+new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(new Date(data.checked_at));
  } catch (error) {
    panel.innerHTML = '<div class="operation-status"><span class="operation-indicator attention"></span><div><strong>Diagnostics unavailable</strong><small>'+escapeHtml(error.message)+'</small></div><span class="operation-state">UNKNOWN</span></div>';
    $("#operations-checked").textContent = "The checks could not be completed.";
  }
};
const globalSearchSources = [
  { path:"/api/projects", key:"projects", kind:"Project", view:"all" },
  { path:"/api/providers", key:"providers", kind:"Platform provider", view:"integrations" },
  { path:"/api/task-templates", key:"templates", kind:"Task template", view:"tasks" },
  { path:"/api/agent-assignments", key:"assignments", kind:"Agent assignment", view:"workforce" },
  { path:"/api/agent-events", key:"events", kind:"Workforce event", view:"workforce" },
  { path:"/api/resources?limit=100&offset=0", key:"resources", kind:"Resource", view:"integrations" },
  { path:"/api/tasks?limit=100", key:"tasks", kind:"Task", view:"tasks" },
  { path:"/api/agents", key:"agents", kind:"Agent", view:"workforce" },
  { path:"/api/ai-offices", key:"offices", kind:"AI Office", view:"ai-offices" },
  { path:"/api/ai-offices", key:"handoffs", kind:"AI Office handoff", view:"ai-offices" },
  { path:"/api/conversations", key:"conversations", kind:"Conversation", view:"messenger" },
  { path:"/api/knowledge?limit=100", key:"documents", kind:"Knowledge", view:"knowledge" },
  { path:"/api/orchestration-plans", key:"plans", kind:"Orchestration plan", view:"orchestrator" },
  { path:"/api/automations", key:"workflows", kind:"Automation", view:"automation" },
  { path:"/api/monitoring/incidents", key:"incidents", kind:"Incident", view:"monitoring" },
  { path:"/api/approvals", key:"approvals", kind:"Approval", view:"approvals" },
  { path:"/api/provider-connections", key:"connections", kind:"Provider account", view:"integrations" },
  { path:"/api/ai-providers", key:"catalog", kind:"AI Provider", view:"ai-providers" },
  { path:"/api/ai-providers", key:"connections", kind:"AI Provider connection", view:"ai-providers" },
  { path:"/api/ai-providers", key:"models", kind:"Model profile", view:"ai-providers" },
  { path:"/api/ai-providers", key:"routingProfiles", kind:"Routing profile", view:"ai-providers" },
  { path:"/api/mcp", key:"servers", kind:"MCP server", view:"mcp" },
  { path:"/api/mcp", key:"tools", kind:"MCP tool metadata", view:"mcp" },
  { path:"/api/central-agent/overview", key:"intakes", kind:"Central Agent intake", view:"central-agent" },
  { path:"/api/provider-sync-state", key:"sync", kind:"Provider sync", view:"integrations" },
  { path:"/api/audit-events", key:"events", kind:"Audit event", view:"integrations" },
  { path:"/api/approval-events", key:"events", kind:"Approval event", view:"approvals" }
];
const mapWithConcurrency = async (items, limit, mapper) => {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, Number(limit) || 1), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try { results[index] = await mapper(items[index], index); }
      catch (error) { results[index] = { error }; }
    }
  });
  await Promise.all(workers);
  return results;
};
const safeGlobalSearchText = (record) => Object.entries(record || {})
  .filter(([key,value]) => !/(credential|secret|token|password|private|encrypted|details_json)/i.test(key) && ["string","number","boolean"].includes(typeof value))
  .map(([key,value]) => key + " " + String(value)).join(" ").toLowerCase();
const loadAllGlobalSearchResources = async () => {
  const resources = [];
  let offset = 0;
  for (let page = 0; page < 101; page += 1) {
    const result = await api("/api/resources?limit=100&offset=" + offset);
    const rows = Array.isArray(result.resources) ? result.resources : [];
    resources.push(...rows);
    if (result.next_offset === null || result.next_offset === undefined) return { resources, incomplete: false };
    const next = Number(result.next_offset);
    if (!Number.isSafeInteger(next) || next <= offset || next > 10000) return { resources, incomplete: true };
    offset = next;
  }
  return { resources, incomplete: true };
};
const buildGlobalSearchIndex = async () => {
  if (state.globalSearchIndex && Date.now() - state.globalSearchFetchedAt < 60000) return state.globalSearchIndex;
  if (state.globalSearchPromise) return state.globalSearchPromise;
  const uniquePaths=[...new Set(globalSearchSources.map((source)=>source.path))];
  state.globalSearchPromise = Promise.allSettled(uniquePaths.map((path)=>path.startsWith("/api/resources?")?loadAllGlobalSearchResources():api(path))).then((results)=>{
    const responseByPath=new Map(uniquePaths.map((path,index)=>[path,results[index]]));
    const items=[];
    const unavailable=results.filter((result)=>result.status==="rejected"||(result.status==="fulfilled"&&result.value?.incomplete===true)).length;
    for(const source of globalSearchSources){
      const result=responseByPath.get(source.path);
      if(!result||result.status!=="fulfilled")continue;
      const rows=result.value[source.key]||[];
      for(const record of rows){
        const title=record.name||record.title||record.display_name||record.action||record.code||record.id||source.kind;
        const detail=record.description||record.summary||record.last_message||[record.status,record.priority,record.provider_key,record.workspace_name].filter(Boolean).join(" · ")||source.kind;
        items.push({kind:source.kind,view:source.view,title:String(title),detail:String(detail),search:safeGlobalSearchText(record)});
        if(source.key==="projects"&&Array.isArray(record.shortcuts)){
          for(const shortcut of record.shortcuts){
            items.push({kind:"Shortcut",view:"all",title:String(shortcut.title||"Shortcut"),detail:String(record.name||"Project")+" · "+String(shortcut.url||""),search:safeGlobalSearchText(shortcut)+" "+String(record.name||"").toLowerCase()});
          }
        }
      }
    }
    state.globalSearchIndex={items,unavailable};
    state.globalSearchFetchedAt=Date.now();
    state.globalSearchPromise=null;
    return state.globalSearchIndex;
  }).catch((error)=>{state.globalSearchPromise=null;throw error;});
  return state.globalSearchPromise;
};
const universalCommandCatalog = [
  { title: "Open all projects", detail: "Show the complete ecosystem portfolio", terms: "home portfolio workspaces projects", action: "view", view: "all" },
  { title: "Open favorites", detail: "Show pinned and favorite resources", terms: "favorite pinned shortcuts", action: "view", view: "favorites" },
  { title: "Open recently opened", detail: "Return to recently visited resources", terms: "recent history last opened", action: "view", view: "recent" },
  { title: "Open Organization", detail: "Organization profile and membership visibility", terms: "organization members roles", action: "view", view: "organization" },
  { title: "Open GitHub", detail: "Repositories and engineering insights", terms: "github repositories pull requests branches commits", action: "view", view: "github" },
  { title: "Open Task Engine", detail: "Tasks, templates and run history", terms: "tasks task engine work", action: "view", view: "tasks" },
  { title: "Open AI Workforce", detail: "Agent profiles, assignments and activity", terms: "agents workforce assignments", action: "view", view: "workforce" },
  { title: "Open Central Agent", detail: "Central Agent intake and coordination", terms: "central agent intake", action: "view", view: "central-agent" },
  { title: "Open Orchestrator", detail: "Orchestration plans and coordination history", terms: "orchestrator plans orchestration", action: "view", view: "orchestrator" },
  { title: "Open Automation", detail: "Workflow definitions and dry-run history", terms: "automation workflows triggers", action: "view", view: "automation" },
  { title: "Open AI Offices", detail: "Office directory, resources and handoffs", terms: "ai offices collaboration", action: "view", view: "ai-offices" },
  { title: "Open Messenger", detail: "Conversations and messages", terms: "messenger conversations messages", action: "view", view: "messenger" },
  { title: "Open Knowledge", detail: "Knowledge library and documents", terms: "knowledge documents search", action: "view", view: "knowledge" },
  { title: "Open Integrations", detail: "Connected provider inventory and sync status", terms: "integrations providers connections resources", action: "view", view: "integrations" },
  { title: "Open AI Providers", detail: "Provider configuration and routing metadata", terms: "ai providers models routing", action: "view", view: "ai-providers" },
  { title: "Open MCP", detail: "MCP server registry and tool metadata", terms: "mcp servers tools", action: "view", view: "mcp" },
  { title: "Open Security", detail: "Security posture and governance visibility", terms: "security governance access", action: "view", view: "security" },
  { title: "Open Monitoring", detail: "Health signals and incident history", terms: "monitoring health incidents", action: "view", view: "monitoring" },
  { title: "Open Analytics", detail: "Operational and ecosystem analytics", terms: "analytics metrics reports", action: "view", view: "analytics" },
  { title: "Open Approvals", detail: "Review pending owner approvals", terms: "approvals requests decisions", action: "view", view: "approvals" },
  { title: "Open Administration", detail: "Workspace profile and preferences", terms: "administration admin settings preferences", action: "view", view: "admin" },
  { title: "Create a project", detail: "Open the project creation form", terms: "new project create workspace", action: "dialog", view: "all", button: "#add-project" },
  { title: "Create a task", detail: "Open the Task Engine creation form; does not start execution", terms: "new task create task", action: "dialog", view: "tasks", button: "#add-task" },
  { title: "Create an agent profile", detail: "Open the AI Workforce profile form; does not run an agent", terms: "new agent create workforce profile", action: "dialog", view: "workforce", button: "#add-agent" },
  { title: "Create a Central Agent intake", detail: "Open the intake form; does not dispatch work", terms: "new intake central agent", action: "dialog", view: "central-agent", button: "#add-central-agent-intake" },
  { title: "Create an AI Office", detail: "Open the AI Office form", terms: "new office create ai office", action: "dialog", view: "ai-offices", button: "#add-ai-office" },
  { title: "Create a conversation", detail: "Open the Messenger conversation form", terms: "new conversation message", action: "dialog", view: "messenger", button: "#add-conversation" },
  { title: "Switch color theme", detail: "Toggle the workspace light or dark theme", terms: "theme appearance light dark", action: "theme" },
  { title: "Refresh workspace data", detail: "Reload the portfolio and operational overview", terms: "refresh reload sync", action: "refresh" }
];
const runUniversalCommand = (command) => {
  const panel = $("#global-search-results");
  const input = $("#search");
  if (panel) panel.hidden = true;
  if (input) { input.value = ""; input.setAttribute("aria-expanded", "false"); }
  state.query = "";
  state._visibleCommandResults = [];
  if (command.action === "view") { setView(command.view); return; }
  if (command.action === "dialog") {
    setView(command.view);
    const button = $(command.button);
    if (!button) { showNotice("This command is unavailable because its form control is missing."); return; }
    button.click();
    return;
  }
  if (command.action === "theme") { $("#theme-toggle")?.click(); return; }
  if (command.action === "refresh") { void load(); void loadOperations(); showNotice("Workspace refresh started."); }
};

const isNaturalLanguageCommandIntent = (value) => /^(please\s+)?(open|show|view|go\s+to|navigate\s+to|create|new|add|switch|toggle|change|refresh|reload|buksan|ipakita|pumunta|gumawa|magdagdag|palitan|palit|i-refresh|i-reload)\b/i.test(String(value || "").trim());
const matchNaturalLanguageCommands = (value) => {
  const normalized = String(value || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
  const intent = normalized.match(/^(?:please\s+)?(open|show|view|go\s+to|navigate\s+to|create|new|add|switch|toggle|change|refresh|reload|buksan|ipakita|pumunta|gumawa|magdagdag|palitan|palit|i-refresh|i-reload)\b/);
  if (!intent) return [];
  const verb = intent[1];
  const action = /^(create|new|add|gumawa|magdagdag)$/.test(verb) ? "dialog" : /^(switch|toggle|change|palitan|palit)$/.test(verb) ? "theme" : /^(refresh|reload|i-refresh|i-reload)$/.test(verb) ? "refresh" : "view";
  let target = normalized.replace(/^(?:please\s+)?(?:open|show|view|go\s+to|navigate\s+to|create|new|add|switch|toggle|change|refresh|reload|buksan|ipakita|pumunta|gumawa|magdagdag|palitan|palit|i-refresh|i-reload)\b/, "").replace(/\b(a|an|the|my|me|to|please|page|screen|module|ang|ng|sa|mga)\b/g, " ").replace(/\s+/g, " ").trim();
  if (action === "refresh") target = normalized;
  const words = target.split(" ").filter(Boolean);
  return universalCommandCatalog
    .map((command) => {
      const haystack = (command.title + " " + command.detail + " " + command.terms).toLowerCase();
      const score = words.length ? words.filter((word) => haystack.includes(word)).length : 1;
      return { command, score };
    })
    .filter((item) => item.command.action === action && item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((item) => item.command);
};
const renderGlobalSearch = async (value) => {
  const panel=$("#global-search-results");
  const input=$("#search");
  if(!panel||!input)return;
  const rawQuery=String(value||"").trim();
  const query=rawQuery.toLowerCase();
  const explicitCommandMode=rawQuery.startsWith(">");
  const naturalCommandMatches=!explicitCommandMode&&isNaturalLanguageCommandIntent(rawQuery)?matchNaturalLanguageCommands(rawQuery):[];
  if(explicitCommandMode||naturalCommandMatches.length){
    const commandQuery=rawQuery.slice(1).trim().toLowerCase();
    const matches=explicitCommandMode
      ? universalCommandCatalog.filter((item)=>(item.title+" "+item.detail+" "+item.terms).toLowerCase().includes(commandQuery)).slice(0,30)
      : naturalCommandMatches;
    panel.hidden=false;
    input.setAttribute("aria-expanded","true");
    panel.innerHTML=(matches.length?matches.map((item,i)=>'<button class="global-search-result" type="button" role="option" aria-selected="false" data-command-result="'+i+'"><span class="global-search-type">COMMAND</span><span class="global-search-copy"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail)+'</small></span><span class="global-search-arrow" aria-hidden="true">↵</span></button>').join(""):'<div class="global-search-empty">No matching safe workspace commands. Try “> tasks” or “open tasks”.</div>');
    state._visibleCommandResults=matches;
    state._visibleGlobalSearch=[];
    return;
  }
  state._visibleCommandResults=[];
  if(query.length<2){panel.hidden=true;input.setAttribute("aria-expanded","false");return;}
  panel.hidden=false;
  input.setAttribute("aria-expanded","true");
  panel.innerHTML='<div class="global-search-loading">Searching across your workspace…</div>';
  try{
    const index=await buildGlobalSearchIndex();
    if(input.value.trim().toLowerCase()!==query)return;
    const matches=index.items.filter((item)=>(item.title+" "+item.detail+" "+item.kind+" "+item.search).toLowerCase().includes(query)).slice(0,12);
    panel.innerHTML=(matches.length?matches.map((item,i)=>'<button class="global-search-result" type="button" role="option" aria-selected="false" data-global-search-result="'+i+'"><span class="global-search-type">'+escapeHtml(item.kind)+'</span><span class="global-search-copy"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail)+'</small></span><span class="global-search-arrow" aria-hidden="true">↗</span></button>').join(""):'<div class="global-search-empty">No matching records found in the available workspace data.</div>')+(index.unavailable?'<div class="global-search-note">'+escapeHtml(index.unavailable)+' module data source(s) were unavailable. Results may be incomplete.</div>':'');
    state._visibleGlobalSearch=matches;
  }catch(error){
    panel.innerHTML='<div class="global-search-empty">Global search is unavailable: '+escapeHtml(error.message)+'</div>';
  }
};
const formatActivityAge = (value) => {
  if (!value) return "Timestamp unavailable";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Timestamp unavailable";
  const elapsed = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return "Recorded just now";
  if (minutes < 60) return "Recorded " + minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return "Recorded " + hours + "h ago";
  const days = Math.floor(hours / 24);
  if (days < 30) return "Recorded " + days + "d ago";
  return "Recorded " + new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(timestamp));
};
const loadCommandOverview = async () => {
  const queue = $("#command-action-queue");
  const pulse = $("#command-platform-pulse");
  const activity = $("#command-recent-activity");
  if (!queue || !pulse || !activity) return;
  queue.innerHTML = '<div class="command-loading">Checking owner actions…</div>';
  pulse.innerHTML = '<div class="command-loading">Checking connected systems…</div>';
  activity.innerHTML = '<div class="command-loading">Loading recent activity…</div>';
  const [monitoringResult, approvalsResult, tasksResult, connectionsResult, auditResult, approvalEventsResult, agentEventsResult, centralAgentResult, incidentsResult, analyticsResult, analyticsSnapshotsResult] = await Promise.allSettled([
    api("/api/monitoring/overview"),
    api("/api/approvals"),
    api("/api/tasks?limit=100"),
    api("/api/provider-connections"),
    api("/api/audit-events"),
    api("/api/approval-events"),
    api("/api/agent-events"),
    api("/api/central-agent/overview"),
    api("/api/monitoring/incidents"),
    api("/api/analytics/overview"),
    api("/api/analytics/snapshots")
  ]);
  const commandChartTargets = {
    bar: "#command-analytics-status-bar",
    donut: "#command-analytics-status-donut",
    trend: "#command-analytics-history-line"
  };
  if (analyticsResult.status === "fulfilled") {
    renderAnalyticsCharts(
      analyticsResult.value.analytics,
      analyticsSnapshotsResult.status === "fulfilled" ? analyticsSnapshotsResult.value.snapshots || [] : [],
      commandChartTargets
    );
    if (analyticsSnapshotsResult.status === "rejected") {
      const trend = $(commandChartTargets.trend);
      if (trend) trend.innerHTML = '<div class="chart-empty"><strong>Trend history is unavailable.</strong><span>'+escapeHtml(analyticsSnapshotsResult.reason?.message || "The snapshot service could not be reached.")+'</span></div>';
    }
  } else {
    for (const selector of Object.values(commandChartTargets)) {
      const target = $(selector);
      if (target) target.innerHTML = '<div class="chart-empty"><strong>Analytics data is unavailable.</strong><span>'+escapeHtml(analyticsResult.reason?.message || "The analytics service could not be reached.")+'</span></div>';
    }
  }
  const monitoring = monitoringResult.status === "fulfilled" ? monitoringResult.value.monitoring : null;
  const approvals = approvalsResult.status === "fulfilled" ? approvalsResult.value.approvals || [] : [];
  const tasks = tasksResult.status === "fulfilled" ? tasksResult.value.tasks || [] : [];
  const connections = connectionsResult.status === "fulfilled" ? connectionsResult.value.connections || [] : [];
  const events = auditResult.status === "fulfilled" ? auditResult.value.events || [] : [];
  const actions = [];
  const pendingApprovals = approvals.filter((item) => item.status === "pending");
  if (pendingApprovals.length) actions.push({ view:"approvals", title:pendingApprovals.length+" approval request"+(pendingApprovals.length===1?"":"s")+" need review", detail:"Review the requested action, target, risk, and environment before deciding.", state:"ACTION REQUIRED" });
  const blockedTasks = tasks.filter((item) => item.status === "blocked");
  const overdueTasks = tasks.filter((item) => item.due_at && Date.parse(item.due_at) < Date.now() && !["completed","cancelled"].includes(item.status));
  if (blockedTasks.length) actions.push({ view:"tasks", title:blockedTasks.length+" blocked task"+(blockedTasks.length===1?"":"s"), detail:"Open the Task Engine to inspect dependencies and unblock work.", state:"BLOCKED" });
  if (overdueTasks.length) actions.push({ view:"tasks", title:overdueTasks.length+" overdue task"+(overdueTasks.length===1?"":"s"), detail:"Review due dates and current task status.", state:"OVERDUE" });
  if (monitoring && monitoring.status !== "healthy") {
    const issueSummary=(monitoring.issues||[]).slice(0,2).map((issue)=>issue.summary).filter(Boolean).join(" · ");
    actions.push({ view:"monitoring", title:"Monitoring reports "+String(monitoring.status).replaceAll("_"," "), detail:issueSummary||(monitoring.issues||[]).length+" active health signal(s). Review the monitoring details.", state:"ATTENTION" });
  }
  const monitoringChecks=monitoring?.checks||{};
  if(Number(monitoringChecks.failedProviderSyncs)>0)actions.push({view:"integrations",title:monitoringChecks.failedProviderSyncs+" provider sync job(s) failed",detail:"Review synchronization state and provider account health.",state:"SYNC FAILED"});
  if(Number(monitoringChecks.failedTaskRuns24h)>0)actions.push({view:"tasks",title:monitoringChecks.failedTaskRuns24h+" task run(s) failed in the last 24 hours",detail:"Inspect task run events and decide whether a safe retry is appropriate.",state:"RUN FAILED"});
  const activeIncidents = incidentsResult.status === "fulfilled"
    ? (incidentsResult.value.incidents || []).filter((item) => ["open", "acknowledged"].includes(item.status))
    : [];
  if (activeIncidents.length) {
    const criticalIncidents = activeIncidents.filter((item) => item.severity === "critical").length;
    actions.push({
      view: "monitoring",
      title: activeIncidents.length + " active monitoring incident" + (activeIncidents.length === 1 ? "" : "s"),
      detail: criticalIncidents
        ? criticalIncidents + " critical incident(s) require review; inspect incident history and status."
        : "Review open and acknowledged incidents and their latest health signals.",
      state: criticalIncidents ? "CRITICAL INCIDENT" : "OPEN INCIDENT"
    });
  }
  const centralAgentIntakes = centralAgentResult.status === "fulfilled"
    ? (centralAgentResult.value.intakes || []).filter((item) => item.status === "accepted")
    : [];
  if (centralAgentIntakes.length) {
    actions.push({
      view: "central-agent",
      title: centralAgentIntakes.length + " Central Agent intake" + (centralAgentIntakes.length === 1 ? "" : "s") + " awaiting owner review",
      detail: "Review accepted requests and their linked Task Engine records. No autonomous execution is enabled.",
      state: "OWNER REVIEW"
    });
  }
  const connectionIssues = connections.filter((item) => item.status !== "connected");
  if (connectionsResult.status==="fulfilled" && connections.length===0) actions.push({ view:"integrations", title:"Connect your first platform", detail:"Connect GitHub, Cloudflare, Supabase, or Vercel to begin owner-scoped resource discovery.", state:"SETUP" });
  else if (connectionIssues.length) actions.push({ view:"integrations", title:connectionIssues.length+" provider connection"+(connectionIssues.length===1?"":"s")+" need attention", detail:"Check disconnected or unverified accounts before relying on resource discovery.", state:"CHECK CONNECTION" });
  if (!state.projects.length) actions.push({ view:"all", action:"new-project", title:"Create your first workspace", detail:"Add a business, project, website, or system to build your ecosystem portfolio.", state:"GET STARTED" });
  const actionFailures = [monitoringResult,approvalsResult,tasksResult,connectionsResult,centralAgentResult,incidentsResult].filter((item)=>item.status==="rejected").length;
  const activityFailures = [auditResult,approvalEventsResult,agentEventsResult,centralAgentResult,incidentsResult].filter((item)=>item.status==="rejected").length;
  const unavailableOperationalSources = [
    { result: monitoringResult, view: "monitoring", label: "Monitoring overview" },
    { result: approvalsResult, view: "approvals", label: "Approval requests" },
    { result: tasksResult, view: "tasks", label: "Task register" },
    { result: connectionsResult, view: "integrations", label: "Provider connections" },
    { result: centralAgentResult, view: "central-agent", label: "Central Agent intake" },
    { result: incidentsResult, view: "monitoring", label: "Monitoring incidents" }
  ].filter((source) => source.result.status === "rejected");
  for (const source of unavailableOperationalSources) {
    actions.push({
      view: source.view,
      title: source.label + " could not be checked",
      detail: "Open this module to inspect the unavailable data source. The dashboard cannot confirm its current state.",
      state: "CHECK SOURCE"
    });
  }
  if (!actions.length && actionFailures === 0) {
    queue.innerHTML = '<div class="command-clear"><span class="command-clear-mark">✓</span><div><strong>No outstanding owner actions detected</strong><p>The available approval, task, monitoring, and connection checks returned no current attention items.</p></div></div>';
  } else {
    queue.innerHTML = actions.map((item)=>'<button class="command-action" type="button" '+(item.action?'data-command-action="'+escapeHtml(item.action)+'"':'data-command-view="'+escapeHtml(item.view)+'"')+'><span class="command-action-copy"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail)+'</small></span><span class="command-action-state">'+escapeHtml(item.state)+'</span><span class="command-action-arrow" aria-hidden="true">↗</span></button>').join("") +
      (actionFailures ? '<p class="command-data-note">'+actionFailures+' operational source(s) could not be checked. This is not a clean bill of health; use the source-specific review items above.</p>' : "");
    if (!actions.length && actionFailures) queue.innerHTML = '<div class="command-unavailable"><strong>Owner action status is incomplete</strong><p>Some sources could not be checked. Open the relevant modules to verify current state.</p></div>';
  }
  const connected = connections.filter((item)=>item.status==="connected").length;
  const pulseRows = [
    {label:"Monitoring",value:monitoring?String(monitoring.status).toUpperCase():"UNAVAILABLE",detail:monitoring?(monitoring.issues||[]).length+" active signal(s)":"Monitoring data could not be loaded",view:"monitoring",ok:monitoring?.status==="healthy"},
    {label:"Provider accounts",value:connectionsResult.status==="fulfilled"?(connections.length?connected+" / "+connections.length+" connected":"NOT CONNECTED"):"UNAVAILABLE",detail:connectionsResult.status==="fulfilled"?(connections.length?"Connected accounts across supported providers":"No provider accounts are connected yet"):"Connection data could not be loaded",view:"integrations",ok:connectionsResult.status==="fulfilled"&&connections.length>0&&connectionIssues.length===0},
    {label:"Approvals",value:approvalsResult.status==="fulfilled"?pendingApprovals.length+" pending":"UNAVAILABLE",detail:approvalsResult.status==="fulfilled"?approvals.length+" recorded requests":"Approval data could not be loaded",view:"approvals",ok:approvalsResult.status==="fulfilled"&&pendingApprovals.length===0},
    {label:"Task register",value:tasksResult.status==="fulfilled"?tasks.length+" tracked":"UNAVAILABLE",detail:tasksResult.status==="fulfilled"?blockedTasks.length+" blocked · "+overdueTasks.length+" overdue":"Task data could not be loaded",view:"tasks",ok:tasksResult.status==="fulfilled"&&!blockedTasks.length&&!overdueTasks.length}
  ];
  pulse.innerHTML = pulseRows.map((item)=>'<button class="command-pulse-row" type="button" data-command-view="'+escapeHtml(item.view)+'"><span class="command-pulse-dot '+(item.ok?"good":"attention")+'"></span><span class="command-pulse-copy"><strong>'+escapeHtml(item.label)+'</strong><small>'+escapeHtml(item.detail)+'</small></span><span class="command-pulse-value">'+escapeHtml(item.value)+'</span><span aria-hidden="true">↗</span></button>').join("");
  const activityRows=[];
  if(auditResult.status==="fulfilled")for(const item of events)activityRows.push({title:item.action||"Integration event",detail:[item.provider_key,item.target_type,item.target_id,item.result].filter(Boolean).join(" · "),created_at:item.created_at,kind:"AUDIT"});
  if(approvalEventsResult.status==="fulfilled")for(const item of approvalEventsResult.value.events||[]){const detail=item.details||{};activityRows.push({title:detail.action||item.event_type||"Approval event",detail:["Approval",detail.target_type,detail.target_id,item.event_type].filter(Boolean).join(" · "),created_at:item.created_at,kind:"APPROVAL"});}
  if(agentEventsResult.status==="fulfilled")for(const item of agentEventsResult.value.events||[])activityRows.push({title:item.event_type||"Agent event",detail:[item.agent_name||item.agent_id,item.task_title||item.task_id].filter(Boolean).join(" · "),created_at:item.created_at,kind:"WORKFORCE"});
  if(centralAgentResult.status==="fulfilled")for(const item of centralAgentResult.value.intakes||[])activityRows.push({title:item.title||"Central Agent intake",detail:["CENTRAL AGENT",item.status,item.priority].filter(Boolean).join(" · "),created_at:item.created_at,kind:"INTAKE"});
  if(incidentsResult.status==="fulfilled")for(const item of incidentsResult.value.incidents||[])activityRows.push({title:item.title||item.code||"Monitoring incident",detail:["MONITORING",item.severity,item.status].filter(Boolean).join(" · "),created_at:item.created_at||item.updated_at,kind:"INCIDENT"});
  activityRows.sort((a,b)=>{
    const aTime=Date.parse(a.created_at||"");
    const bTime=Date.parse(b.created_at||"");
    const safeATime=Number.isFinite(aTime)?aTime:0;
    const safeBTime=Number.isFinite(bTime)?bTime:0;
    return safeBTime-safeATime;
  });
  activity.innerHTML=activityRows.length?activityRows.slice(0,6).map((item)=>'<div class="command-activity-row"><span class="command-activity-dot"></span><div><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail||"Workspace event")+(item.detail?" · ":"")+escapeHtml(formatActivityAge(item.created_at))+'</small></div><span class="command-activity-kind">'+escapeHtml(item.kind)+'</span></div>').join(""):activityFailures?'<div class="command-unavailable"><strong>Recent activity is incomplete</strong><p>'+activityFailures+' activity source(s) could not be loaded.</p></div>':'<div class="command-empty">No recent activity has been recorded yet.</div>';
  if(activityFailures&&activityRows.length)activity.innerHTML+='<p class="command-data-note">'+activityFailures+' activity source(s) were unavailable; this feed may be incomplete.</p>';
  state.commandOverview = { monitoring, pendingApprovals:pendingApprovals.length, blockedTasks:blockedTasks.length, overdueTasks:overdueTasks.length, connected, totalConnections:connections.length, checkedAt:new Date().toISOString() };
  $("#command-checked").textContent = "Last checked "+new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(new Date(state.commandOverview.checkedAt));
};
const load = async () => {
  try {
    const data = await api("/api/projects");
    state.projects = Array.isArray(data.projects) ? data.projects : [];
    void loadNotifications();
    render();
    if (["all","favorites","recent"].includes(state.view)) void loadCommandOverview();
    return true;
  } catch (error) {
    grid.innerHTML = '<div class="empty workspace-load-error"><strong>Workspace data could not be loaded.</strong><p>'+escapeHtml(error.message)+'</p><button class="secondary-button" type="button" data-retry-workspace-load>Retry loading workspace</button></div>';
    showNotice(error.message);
    grid.querySelector("[data-retry-workspace-load]")?.addEventListener("click", () => { void load(); });
    return false;
  }
};
const renderIntegrationRows = (container, rows, emptyMessage, renderRow) => {
  container.innerHTML = rows.length ? rows.map(renderRow).join("") : '<div class="integration-empty">'+escapeHtml(emptyMessage)+'</div>';
};
const loadIntegrations = async (append = false) => {
  const notice = $("#integrations-notice");
  loadInfraDependencies();
  loadInfraDeployments();
  loadReleaseReadiness();
  loadDeploymentHistory();
  loadPostDeploymentAssessments();
  loadWebhookEndpoints();
  loadPlatformVersions();
  loadInfraHealth();
  loadInfraEnvironments();
  loadInfraCapacity();
  loadInfraCosts();
  try {
    const offset = append ? state.resourceOffset : 0;
    const [providersResult, connectionsResult, resourcesResult, syncResult, auditResult] = await Promise.allSettled([
      api("/api/providers"),
      api("/api/provider-connections"),
      api("/api/resources?limit=50&offset="+offset+"&q="+encodeURIComponent($("#resource-inventory-search")?.value || "")+"&provider="+encodeURIComponent($("#resource-provider-filter")?.value || "")+"&status="+encodeURIComponent($("#resource-status-filter")?.value || "")+"&lifecycle="+encodeURIComponent($("#resource-lifecycle-filter")?.value || "")+"&environment="+encodeURIComponent($("#resource-environment-filter")?.value || "")),
      api("/api/provider-sync-state"),
      api("/api/audit-events")
    ]);
    const requiredResults = [providersResult, connectionsResult, resourcesResult, syncResult];
    const failedRequired = requiredResults.find((result) => result.status === "rejected");
    if (failedRequired) throw failedRequired.reason;
    const providers = providersResult.value;
    const connections = connectionsResult.value;
    const resources = resourcesResult.value;
    const sync = syncResult.value;
    const audit = auditResult.status === "fulfilled" ? auditResult.value : { events: [] };
    const auditRestricted = auditResult.status === "rejected";
    state.integrationData = { providers: providers.providers || [], connections: connections.connections || [], resources: resources.resources || [], total: resources.total || 0, nextOffset: resources.next_offset, sync: sync.sync || [], events: audit.events || [] };
    if (append && state._resourceRows) state.integrationData.resources = [...state._resourceRows, ...state.integrationData.resources];
    state._resourceRows = state.integrationData.resources;
    state.resourceOffset = state.integrationData.resources.length;
    $("#integration-summary").innerHTML = [
      ["PROVIDERS",state.integrationData.providers.length],
      ["CONNECTED ACCOUNTS",state.integrationData.connections.filter((item)=>item.status==="connected").length],
      ["INVENTORY RESOURCES",state.integrationData.total],
      ["SYNC JOBS",state.integrationData.sync.length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    const analyticsSummary = $("#automation-analytics");
    const analyticsTrend = $("#automation-analytics-trend");
    const analyticsRisk = $("#automation-analytics-risk");
    let analytics = null;
    try { analytics = await api("/api/automations/analytics?days=30"); }
    catch (error) {
      if (analyticsSummary) analyticsSummary.innerHTML = '<p class="command-data-note">Automation analytics unavailable: '+escapeHtml(error.message)+'</p>';
      if (analyticsTrend) analyticsTrend.textContent = "Daily trend unavailable.";
      if (analyticsRisk) analyticsRisk.textContent = "Risk distribution unavailable.";
    }
    if (analytics && analyticsSummary) {
      const cards = [
        ["PLANS · "+analytics.window_days+" DAYS", analytics.runs.total],
        ["CANCELLED PLANS", analytics.runs.cancelled],
        ["APPROVAL-REQUIRED", analytics.runs.approval_required],
        ["BLOCKED STEPS", analytics.steps.blocked]
      ];
      analyticsSummary.innerHTML = cards.map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
      if (analyticsTrend) {
        analyticsTrend.innerHTML = analytics.daily.length
          ? analytics.daily.map((day)=>'<div class="automation-version-row"><strong>'+escapeHtml(day.day)+'</strong><small>'+escapeHtml(day.total)+' plans · '+escapeHtml(day.planned)+' pending · '+escapeHtml(day.cancelled)+' cancelled</small></div>').join("")
          : '<p class="field-help">No dry-run plans were recorded in this reporting window.</p>';
      }
      if (analyticsRisk) {
        analyticsRisk.innerHTML = analytics.steps.by_risk.length
          ? analytics.steps.by_risk.map((risk)=>'<div class="automation-version-row"><strong>'+escapeHtml(risk.risk_level.replaceAll("_"," ").toUpperCase())+'</strong><small>'+escapeHtml(risk.count)+' steps · '+escapeHtml(risk.blocked)+' blocked in dry-run plans</small></div>').join("")
          : '<p class="field-help">No step records were found in this reporting window.</p>';
      }
    }
    renderIntegrationRows($("#provider-catalog"),state.integrationData.providers,"No providers are registered.",(provider)=>{
      const count=state.integrationData.connections.filter((item)=>item.provider_key===provider.key).length;
      const isCloudflare=provider.key==="cloudflare";
      const isGitHub=provider.key==="github";
      const isSupabase=provider.key==="supabase";
      const isVercel=provider.key==="vercel";
      const status=provider.implementationStatus==="read_only"?"READ ONLY":provider.implementationStatus==="adapter_contract"?"ADAPTER READY · LIVE VERIFICATION PENDING":"CATALOG ONLY";
      return '<article class="provider-card"><div class="provider-card-top"><span class="provider-mark">'+escapeHtml(provider.name.slice(0,1))+'</span><span class="integration-state state-catalog">'+status+'</span></div><h4>'+escapeHtml(provider.name)+'</h4><p>'+escapeHtml(provider.description)+'</p><div class="provider-card-meta"><span>'+escapeHtml(provider.resourceTypes.length)+' resource types</span><span>'+escapeHtml(count)+' accounts</span></div>'+(isCloudflare?'<button class="secondary-button provider-connect-button" type="button" data-connect-provider="cloudflare">Connect Cloudflare</button>':isSupabase?'<button class="secondary-button provider-connect-button" type="button" data-connect-provider="supabase">Connect Supabase</button>' :isGitHub?'<button class="secondary-button provider-connect-button" type="button" data-connect-provider="github">Connect GitHub App</button>':isVercel?'<button class="secondary-button provider-connect-button" type="button" data-connect-provider="vercel">Connect Vercel</button>':'')+'</article>';
    });
    renderIntegrationRows($("#provider-connections"),state.integrationData.connections,"No provider accounts are connected yet. Connect a supported provider to begin read-only resource discovery.",(item)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(item.display_name)+'</strong><small>'+escapeHtml(item.provider_key)+' · '+escapeHtml(item.external_account_id)+'</small>'+(item.provider_key==="cloudflare"||item.provider_key==="github"||item.provider_key==="supabase"||item.provider_key==="vercel"?'<div class="provider-discovery-actions">'+(item.status!=="disconnected"?'<button class="mini-button" type="button" data-check-connection="'+escapeHtml(item.id)+'">Check connection</button>':'')+(item.status==="connected"?(item.provider_key==="cloudflare"?'<button class="mini-button" type="button" data-discover="worker" data-connection="'+escapeHtml(item.id)+'">Discover Workers</button><button class="mini-button" type="button" data-discover="d1_database" data-connection="'+escapeHtml(item.id)+'">Discover D1</button><button class="mini-button" type="button" data-discover="r2_bucket" data-connection="'+escapeHtml(item.id)+'">Discover R2 buckets</button><button class="mini-button" type="button" data-discover="kv_namespace" data-connection="'+escapeHtml(item.id)+'">Discover Workers KV</button>':item.provider_key==="github"?'<button class="mini-button" type="button" data-discover="organization" data-connection="'+escapeHtml(item.id)+'">Discover Organization</button><button class="mini-button" type="button" data-discover="repository" data-connection="'+escapeHtml(item.id)+'">Discover Repositories</button>':item.provider_key==="vercel"?(item.external_account_id.startsWith("user:")?'<button class="mini-button" type="button" data-discover="user" data-connection="'+escapeHtml(item.id)+'">Discover Personal Account</button>':'<button class="mini-button" type="button" data-discover="team" data-connection="'+escapeHtml(item.id)+'">Discover Team</button>')+'<button class="mini-button" type="button" data-discover="project" data-connection="'+escapeHtml(item.id)+'">Discover Projects</button>':'<button class="mini-button" type="button" data-discover="organization" data-connection="'+escapeHtml(item.id)+'">Discover Organization</button><button class="mini-button" type="button" data-discover="project" data-connection="'+escapeHtml(item.id)+'">Discover Projects</button>')+'<button class="mini-button" type="button" data-disconnect-connection="'+escapeHtml(item.id)+'">Disconnect</button>':'')+'</div>':'')+'</div><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.replaceAll("_"," ").toUpperCase())+'</span></article>'
    );
    $("#resource-total").textContent=state.integrationData.total+" resources";
    const resourceRows=state.integrationData.resources.map((item)=>{
      const resourceHref = safeHttpUrl(item.canonical_url);
      const link = resourceHref && new URL(resourceHref).protocol === "https:" ? '<a href="'+escapeHtml(resourceHref)+'" target="_blank" rel="noopener noreferrer">Open provider resource ↗</a>' : "";
      const githubConnection = item.provider_key === "github" && item.resource_type === "repository" ? state.integrationData.connections.find((connection) => connection.id === item.connection_id && connection.provider_key === "github" && connection.status === "connected") : null;
      const pullRequestAction = githubConnection ? '<div class="provider-discovery-actions"><button class="mini-button" type="button" data-github-pulls data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Pull requests</button><button class="mini-button" type="button" data-github-insight="branches" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Branches</button><button class="mini-button" type="button" data-github-insight="commits" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Commits</button><button class="mini-button" type="button" data-github-insight="workflow_runs" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">CI runs</button><button class="mini-button" type="button" data-github-insight="workflows" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Workflow catalog</button><button class="mini-button" type="button" data-github-insight="branch_protection" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Default branch protection</button><button class="mini-button" type="button" data-github-insight="artifacts" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Build artifacts</button><button class="mini-button" type="button" data-github-insight="dependabot_alerts" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Dependency alerts</button><button class="mini-button" type="button" data-github-insight="code_scanning_alerts" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Code scanning</button><button class="mini-button" type="button" data-github-insight="codeowners" data-connection="'+escapeHtml(githubConnection.id)+'" data-repository="'+escapeHtml(githubConnection.external_account_id+"/"+item.display_name)+'">Code owners</button></div>' : "";
      const workspaceOptions = '<option value="">Unassigned</option>'+state.projects.map((project)=>'<option value="'+escapeHtml(project.id)+'"'+(item.workspace_id===project.id?' selected':'')+'>'+escapeHtml(project.name)+'</option>').join("");
      const ownershipControl = '<div class="provider-discovery-actions"><select data-resource-workspace aria-label="Assign '+escapeHtml(item.display_name)+' to workspace">'+workspaceOptions+'</select><button class="mini-button" type="button" data-assign-resource="'+escapeHtml(item.id)+'">Assign</button></div>';
      const lifecycleOptions = ["active", "paused", "archived"].map((value)=>'<option value="'+value+'"'+(item.lifecycle===value?' selected':'')+'>'+value.charAt(0).toUpperCase()+value.slice(1)+'</option>').join("");
      const lifecycleControl = '<div class="provider-discovery-actions"><select data-resource-lifecycle aria-label="Set '+escapeHtml(item.display_name)+' inventory lifecycle">'+lifecycleOptions+'</select><button class="mini-button" type="button" data-update-lifecycle="'+escapeHtml(item.id)+'">Save lifecycle</button></div>';
      const metadataEntries = item.metadata && typeof item.metadata === "object" ? Object.entries(item.metadata).slice(0, 16) : [];
      const metadataDetails = metadataEntries.length
        ? '<details class="resource-metadata"><summary>Technical details</summary><div>'+metadataEntries.map(([key, value]) => '<span><strong>'+escapeHtml(key.replaceAll("_", " "))+'</strong> '+escapeHtml(String(value))+'</span>').join("")+'</div></details>'
        : "";
      return '<tr><td><strong>'+escapeHtml(item.display_name)+'</strong><small>'+escapeHtml(item.workspace_name || "Unassigned")+'</small>'+metadataDetails+'</td><td>'+escapeHtml(item.provider_key)+'<small>'+escapeHtml(item.resource_type)+'</small></td><td><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></td><td>'+escapeHtml(item.environment)+'</td><td>'+escapeHtml(item.last_synced_at || "Not synced")+'</td><td>'+link+pullRequestAction+ownershipControl+lifecycleControl+'</td></tr>';
    }).join("");
    $("#resource-inventory").innerHTML=resourceRows ? '<table class="integration-table"><thead><tr><th>RESOURCE</th><th>PROVIDER</th><th>STATUS</th><th>ENVIRONMENT</th><th>LAST SYNC</th><th>LINK / ACTIONS</th></tr></thead><tbody>'+resourceRows+'</tbody></table>' : '<div class="integration-empty">No discovered resources yet. Provider discovery will populate this inventory after secure account authorization is implemented.</div>';
    $("#load-more-resources").hidden=state.integrationData.nextOffset===null;
    $("#load-more-resources").disabled=state.integrationData.nextOffset===null;
    renderIntegrationRows($("#provider-sync"),state.integrationData.sync,"No synchronization runs recorded yet.",(item)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(item.connection_name)+' · '+escapeHtml(item.resource_type)+'</strong><small>Last success: '+escapeHtml(item.last_success_at || "Never")+'</small></div><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></article>'
    );
    renderIntegrationRows($("#integration-audit"),state.integrationData.events,"No audit events recorded yet.",(item)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(item.action)+'</strong><small>'+escapeHtml(item.target_type)+' · '+escapeHtml(item.provider_key || "Internal")+' · '+escapeHtml(item.created_at)+'</small></div><span class="integration-state state-'+escapeHtml(item.result)+'">'+escapeHtml(item.result.toUpperCase())+'</span></article>'
    );
    filterIntegrations();
    $("#integrations-checked").textContent="Last checked: "+new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(new Date());
    notice.textContent = auditRestricted
      ? "Inventory loaded. Audit history is restricted to workspace administrators; ask an administrator to review audit events."
      : "";
  } catch(error) {
    notice.textContent=error.message;
  }
};

const loadGitHubPullRequests = async (append = false) => {
  const context = state.githubPullRequests;
  if (!context) return;
  const notice = $("#github-pull-requests-notice");
  const page = append ? context.nextPage : 1;
  if (!page) return;
  const loadMore = $("#github-pull-requests-load-more");
  loadMore.disabled = true;
  try {
    let items = [];
    let nextPage = null;
    if (context.kind === "pull_requests") {
      const query = new URLSearchParams({ connection_id: context.connectionId, repository: context.repository, state: context.state, page: String(page) });
      const result = await api("/api/github/pull-requests?" + query.toString());
      items = result.pull_requests || [];
      nextPage = result.next_page;
    } else {
      const query = new URLSearchParams({ connection_id: context.connectionId, repository: context.repository, kind: context.kind, page: String(page) });
      const result = await api("/api/github/repository-insights?" + query.toString());
      items = context.kind === "branch_protection" && result.protection ? [result.protection] : result.items || [];
      nextPage = result.next_page;
      if (context.kind === "codeowners") {
        context.detail = result.message || "";
        context.codeownersPath = result.codeowners_path || null;
        context.defaultBranch = result.default_branch || null;
      }
    }
    context.items = append ? [...context.items, ...items] : items;
    context.nextPage = nextPage;
    $("#github-pull-requests-list").innerHTML = context.items.length ? context.items.map((item) => {
      if (context.kind === "codeowners") {
        const owners = Array.isArray(item.owners) ? item.owners.join(", ") : "No valid owners";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.pattern || "CODEOWNERS rule")+'</strong><small>Line '+escapeHtml(String(item.line || "—"))+' · '+escapeHtml(owners)+'</small></div><span class="integration-state state-catalog">CODEOWNERS</span></article>';
      }
      if (context.kind === "artifacts") {
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open workflow run ↗</a>' : "";
        const bytes = Number.isFinite(item.sizeInBytes) ? (item.sizeInBytes / 1048576).toFixed(2) + " MB" : "Size unavailable";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.name || "Build artifact")+'</strong><small>'+escapeHtml(bytes)+' · '+(item.expired?"Expired":"Available")+' · Created '+escapeHtml(item.createdAt || "unknown")+' · Expires '+escapeHtml(item.expiresAt || "unknown")+'</small></div><div class="provider-discovery-actions">'+link+'<span class="integration-state '+(item.expired?"state-attention":"state-healthy")+'">'+(item.expired?"EXPIRED":"AVAILABLE")+'</span></div></article>';
      }
      if (context.kind === "branch_protection") {
        const yesNo = (value) => value === null || value === undefined ? "Not reported" : value ? "Enabled" : "Disabled";
        const checks = Array.isArray(item.requiredStatusChecks) ? item.requiredStatusChecks.join(", ") || "No required checks listed" : "Not configured / unavailable";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.branch || "Default branch")+' · '+(item.protected?"Protected":"Not protected")+'</strong><small>Required approvals: '+escapeHtml(String(item.requiredApprovingReviewCount ?? "Not configured"))+' · Code owner reviews: '+escapeHtml(yesNo(item.requireCodeOwnerReviews))+' · Stale reviews dismissed: '+escapeHtml(yesNo(item.dismissStaleReviews))+' · Admin enforcement: '+escapeHtml(yesNo(item.enforceAdmins))+'</small><small>Status checks: '+escapeHtml(checks)+' · Strict checks: '+escapeHtml(yesNo(item.strictStatusChecks))+' · Force pushes: '+escapeHtml(yesNo(item.allowForcePushes))+' · Deletions: '+escapeHtml(yesNo(item.allowDeletions))+' · Conversation resolution: '+escapeHtml(yesNo(item.requiredConversationResolution))+'</small><small>'+escapeHtml(item.message || "Read-only inspection")+'</small></div><span class="integration-state '+(item.protected?"state-healthy":"state-attention")+'">'+(item.protected?"PROTECTED":"NOT PROTECTED")+'</span></article>';
      }
      if (context.kind === "branches") {
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open branch ↗</a>' : "";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.name)+'</strong><small>HEAD '+escapeHtml(item.commitSha)+' · '+(item.protected?"Protected branch":"Unprotected branch")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+(item.protected?"healthy":"attention")+'">'+(item.protected?"PROTECTED":"UNPROTECTED")+'</span>'+link+'</div></article>';
      }
      if (context.kind === "commits") {
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open commit ↗</a>' : "";
        const summary = String(item.message || "").split("\n")[0];
        return '<article class="integration-row"><div><strong>'+escapeHtml(summary || "Commit "+String(item.sha).slice(0,7))+'</strong><small>'+escapeHtml(item.authorName || item.authorLogin || "Unknown author")+' · '+escapeHtml(item.committedAt || "Date unavailable")+' · '+escapeHtml(String(item.sha).slice(0,12))+'</small></div><div class="provider-discovery-actions">'+link+'</div></article>';
      }
      if (context.kind === "workflow_runs") {
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open workflow run ↗</a>' : "";
        const result = String(item.conclusion || item.status || "unknown").toUpperCase();
        const tone = item.conclusion === "success" ? "healthy" : item.conclusion === "failure" || item.conclusion === "cancelled" ? "down" : "attention";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.name || "Workflow run")+'</strong><small>'+escapeHtml(item.branch || "Branch unavailable")+' · '+escapeHtml(item.event || "Event unavailable")+' · '+escapeHtml(item.actor || "Unknown actor")+' · '+escapeHtml(item.updatedAt || "Date unavailable")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+tone+'">'+escapeHtml(result)+'</span>'+link+'</div></article>';
      }
      if (context.kind === "workflows") {
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open workflow ↗</a>' : "";
        const badge = typeof item.badgeUrl === "string" && item.badgeUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.badgeUrl)+'" target="_blank" rel="noopener noreferrer">Status badge ↗</a>' : "";
        return '<article class="integration-row"><div><strong>'+escapeHtml(item.name || "Workflow")+'</strong><small>'+escapeHtml(item.path || "Workflow path unavailable")+' · '+escapeHtml(item.state || "unknown")+' · Updated '+escapeHtml(item.updatedAt || "unknown")+'</small></div><div class="provider-discovery-actions">'+link+badge+'</div></article>';
      }
      if (context.kind === "dependabot_alerts") {
        const severity = String(item.severity || "unknown").toLowerCase();
        const tone = ["critical","high"].includes(severity) ? "down" : severity === "moderate" ? "attention" : "catalog";
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open security alert ↗</a>' : "";
        return '<article class="integration-row"><div><strong>#'+escapeHtml(item.number)+' · '+escapeHtml(item.packageName || "Unknown package")+'</strong><small>'+escapeHtml(item.summary || "Advisory summary unavailable")+' · '+escapeHtml(item.ecosystem || "Unknown ecosystem")+' · '+escapeHtml(item.manifestPath || "Manifest unavailable")+' · Patched: '+escapeHtml(item.firstPatchedVersion || "Not specified")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+tone+'">'+escapeHtml(severity.toUpperCase())+'</span>'+link+'</div></article>';
      }
      if (context.kind === "code_scanning_alerts") {
        const severity = String(item.severity || "unknown").toLowerCase();
        const tone = ["critical","high","error"].includes(severity) ? "down" : ["medium","warning"].includes(severity) ? "attention" : "catalog";
        const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open code scanning alert ↗</a>' : "";
        const location = item.path ? item.path+(item.startLine ? ":"+item.startLine+(item.endLine && item.endLine!==item.startLine ? "-"+item.endLine : "") : "") : "Location unavailable";
        return '<article class="integration-row"><div><strong>#'+escapeHtml(item.number)+' · '+escapeHtml(item.ruleName || item.ruleId || "Code scanning alert")+'</strong><small>'+escapeHtml(item.ruleDescription || item.message || "Rule details unavailable")+' · '+escapeHtml(item.toolName || "Unknown tool")+' · '+escapeHtml(location)+'</small><small>'+escapeHtml(item.ref || "Ref unavailable")+' · '+escapeHtml(String(item.commitSha || "").slice(0,12))+' · Updated '+escapeHtml(item.updatedAt || "unknown")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+tone+'">'+escapeHtml(severity.toUpperCase())+'</span>'+link+'</div></article>';
      }
      const link = typeof item.htmlUrl === "string" && item.htmlUrl.startsWith("https://github.com/") ? '<a href="'+escapeHtml(item.htmlUrl)+'" target="_blank" rel="noopener noreferrer">Open pull request ↗</a>' : "";
      const status = item.mergedAt ? "MERGED" : item.state.toUpperCase();
      return '<article class="integration-row"><div><strong>#'+escapeHtml(item.number)+' · '+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.author || "Unknown author")+' · '+escapeHtml(item.baseBranch || "—")+' ← '+escapeHtml(item.headBranch || "—")+' · Updated '+escapeHtml(item.updatedAt || "unknown")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+(item.mergedAt?"healthy":item.state==="open"?"connected":"attention")+'">'+status+(item.draft?" · DRAFT":"")+'</span>'+link+'</div></article>';
    }).join("") : '<div class="integration-empty">No '+context.kind.replaceAll("_"," ")+' records were returned.</div>';
    notice.textContent = context.kind === "codeowners" ? (context.detail || "CODEOWNERS inspection complete.")+" "+(context.codeownersPath ? "File: "+context.codeownersPath+" · " : "No supported file found · ")+"Default branch: "+(context.defaultBranch || "unknown")+". Read-only view." : context.items.length+" "+context.kind.replaceAll("_"," ")+" record(s) loaded. Read-only view; no GitHub changes can be made here.";
    loadMore.hidden = context.nextPage === null;
  } catch (error) {
    notice.textContent = error.message;
    if (!append) $("#github-pull-requests-list").innerHTML = '<div class="integration-empty">Repository insights could not be loaded. Check the GitHub connection and repository permissions.</div>';
  } finally {
    loadMore.disabled = false;
  }
};

const loadApprovals = async () => {
  const notice=$("#approvals-notice");
  try {
    const [approvals,events]=await Promise.all([api("/api/approvals"),api("/api/approval-events")]);
    state.approvalData={approvals:approvals.approvals||[],events:events.events||[]};
    const counts=["pending","approved","consumed"];
    $("#approval-summary").innerHTML=[
      ["PENDING",state.approvalData.approvals.filter((item)=>item.status==="pending").length],
      ["APPROVED",state.approvalData.approvals.filter((item)=>item.status==="approved").length],
      ["CONSUMED",state.approvalData.approvals.filter((item)=>item.status==="consumed").length],
      ["RECENT EVENTS",state.approvalData.events.length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#approval-list").innerHTML=state.approvalData.approvals.length?state.approvalData.approvals.map((item)=>{
      const target=escapeHtml(item.target_type)+": "+escapeHtml(item.target_id);
      const detail=escapeHtml(item.risk_level)+" · "+escapeHtml(item.environment)+" · "+escapeHtml(item.requested_at);
      const actions=item.status==="pending"?'<div class="provider-discovery-actions"><button class="mini-button" type="button" data-approval-decision="approved" data-approval-id="'+escapeHtml(item.id)+'">Approve</button><button class="mini-button" type="button" data-approval-decision="rejected" data-approval-id="'+escapeHtml(item.id)+'">Reject</button></div>':"";
      return '<article class="integration-row approval-row"><div><strong>'+escapeHtml(item.action)+'</strong><small>'+target+' · '+detail+'</small>'+(item.justification?'<p>'+escapeHtml(item.justification)+'</p>':'')+actions+'</div><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></article>';
    }).join(""):'<div class="integration-empty">No action approval requests have been created.</div>';
    $("#approval-events").innerHTML=state.approvalData.events.length?state.approvalData.events.map((item)=>{
      const detail=item.details||{};
      return '<article class="integration-row"><div><strong>'+escapeHtml(item.event_type.toUpperCase())+' · '+escapeHtml(detail.action||"Approval event")+'</strong><small>'+escapeHtml(detail.target_type||"")+' '+escapeHtml(detail.target_id||"")+' · '+escapeHtml(item.created_at)+'</small></div><span class="integration-state state-'+escapeHtml(item.event_type)+'">'+escapeHtml(item.event_type.toUpperCase())+'</span></article>';
    }).join(""):'<div class="integration-empty">No approval events recorded yet.</div>';
    filterApprovals();
    notice.textContent="";
  } catch(error) { notice.textContent=error.message+" If migration 0006 has not been approved and applied, the Approval Center database is not available yet."; }
};
const approvalHeadersFor = async (action, targetType, targetId, options = {}) => {
  // Always fetch the server's latest rows. Approval Center state may be stale after
  // another tab or view creates/approves a request.
  const latest = await api("/api/approvals");
  const approvals = Array.isArray(latest.approvals) ? latest.approvals : [];
  state.approvalData = { approvals, events: state.approvalData?.events || [] };
  const actorId = String(latest.actor_id || "");
  const now = Date.now();
  const expectedRisk = String(options.riskLevel || "sensitive");
  const expectedEnvironment = String(options.environment || "other");
  const legacyProviderConnectionApproval =
    action === "provider.connection.create" && targetType === "provider_catalog" &&
    ["cloudflare", "supabase", "vercel"].includes(targetId);
  const candidates = approvals.filter((item) => {
    const canonical = item.action === action && item.target_type === targetType && item.target_id === targetId;
    const legacy = legacyProviderConnectionApproval &&
      item.action === "provider.connect" && item.target_type === "provider" &&
      item.target_id === targetId && item.provider_key === targetId;
    return (canonical || legacy) && item.risk_level === expectedRisk && item.environment === expectedEnvironment;
  });
  const match = candidates
    .filter((item) => item.status === "approved" && !item.consumed_at &&
      Boolean(actorId) && item.requester_id === actorId && Boolean(item.approver_id) && item.approver_id !== actorId &&
      Number.isFinite(Date.parse(item.expires_at)) && Date.parse(item.expires_at) > now)
    .sort((a, b) => Date.parse(b.decided_at || b.requested_at) - Date.parse(a.decided_at || a.requested_at))[0];
  if (match) return { "X-Action-Approval-Id": match.id };

  // Reuse an existing unexpired pending request instead of creating duplicates.
  const pending = candidates.some((item) => item.status === "pending" &&
    Number.isFinite(Date.parse(item.expires_at)) && Date.parse(item.expires_at) > now);
  if (pending) return null;

  if (options.createIfMissing === true) {
    const providerKey = action === "provider.connection.create" ? String(options.providerKey || targetId) : null;
    await api("/api/approvals", {
      method: "POST",
      body: JSON.stringify({
        action,
        target_type: targetType,
        target_id: targetId,
        ...(providerKey ? { provider_key: providerKey } : {}),
        risk_level: expectedRisk,
        environment: expectedEnvironment,
        justification: String(options.justification || "Requested action requires an independent active Owner approval before execution.")
      })
    });
    await loadApprovals();
    return null;
  }

  const consumed = candidates.some((item) => item.status === "consumed" || Boolean(item.consumed_at));
  const expired = candidates.some((item) => item.status === "approved" &&
    (!Number.isFinite(Date.parse(item.expires_at)) || Date.parse(item.expires_at) <= now));
  const actorMismatch = candidates.some((item) => item.status === "approved" &&
    item.requester_id === actorId && item.approver_id === actorId);
  const reason = consumed
    ? "The matching approval has already been consumed."
    : expired
      ? "The matching approval has expired."
      : actorMismatch
        ? "A different active workspace Owner must approve this sensitive request."
        : "No approved request has the exact action and target identifiers.";
  throw new Error("No usable owner approval. Required: " + action + " · " + targetType + ":" + targetId +
    " · sensitive / other. " + reason +
    (options.createIfMissing === true ? " A new approval request could not be prepared automatically; review Approval Center and retry." : ""));
};
const filterApprovals = () => {
  const query=state.query.trim().toLowerCase();
  for (const selector of ["#approval-list","#approval-events"]) {
    const container=$(selector);
    for (const item of container.children) item.hidden=Boolean(query)&&!item.textContent.toLowerCase().includes(query);
  }
};
const filterIntegrations = () => {
  const query = state.query.trim().toLowerCase();
  const selectors = ["#provider-catalog", "#provider-connections", "#provider-sync", "#integration-audit"];
  for (const selector of selectors) {
    const container = $(selector);
    for (const item of container.children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  }
  const tableRows = $("#resource-inventory").querySelectorAll("tbody tr");
  for (const row of tableRows) row.hidden = Boolean(query) && !row.textContent.toLowerCase().includes(query);
};
const TASK_STATUS_LABELS = { inbox: "Inbox", ready: "Ready", in_progress: "In progress", blocked: "Blocked", completed: "Completed", cancelled: "Cancelled" };
const TASK_NEXT_STATUSES = {
  inbox: ["inbox", "ready", "in_progress", "cancelled"],
  ready: ["ready", "inbox", "in_progress", "blocked", "cancelled"],
  in_progress: ["in_progress", "ready", "blocked", "completed", "cancelled"],
  blocked: ["blocked", "ready", "in_progress", "cancelled"],
  completed: ["completed", "ready"],
  cancelled: ["cancelled", "inbox"]
};
const renderTasks = () => {
  const query = state.query.trim().toLowerCase();
  const status = $("#task-status-filter").value;
  const priority = $("#task-priority-filter").value;
  const dueFilter = $("#task-due-filter").value;
  const assignmentFilter = $("#task-assignment-filter").value;
  const workspaceFilter = $("#task-workspace-filter").value;
  const now = Date.now();
  const rows = state.tasks.filter((task) => {
    const assignment = state.agentAssignments.find((item) => item.task_id === task.id && ["proposed","accepted"].includes(item.status));
    const assigned = Boolean(assignment);
    const dueTime = task.due_at ? Date.parse(task.due_at) : null;
    const overdue = dueTime !== null && Number.isFinite(dueTime) && dueTime < now && !["completed","cancelled"].includes(task.status);
    const dueMatches = !dueFilter || (dueFilter === "none" && dueTime === null) ||
      (dueFilter === "overdue" && overdue) || (dueFilter === "upcoming" && dueTime !== null && Number.isFinite(dueTime) && dueTime >= now);
    return (!status || task.status === status) &&
      (!priority || task.priority === priority) &&
      dueMatches &&
      (!assignmentFilter || (assignmentFilter === "assigned" ? assigned : !assigned)) &&
      (!workspaceFilter || task.workspace_id === workspaceFilter) &&
      (!query || [task.title, task.description, task.priority, task.status, task.workspace_name].join(" ").toLowerCase().includes(query));
  });
  $("#task-count").textContent = rows.length + (rows.length === 1 ? " task" : " tasks");
  $("#task-list").innerHTML = rows.length ? rows.map((task) => {
    const workspace = state.projects.find((item) => item.id === task.workspace_id);
    const options = (TASK_NEXT_STATUSES[task.status] || [task.status]).map((value) =>
      '<option value="'+value+'" '+(value===task.status?"selected":"")+'>'+escapeHtml(TASK_STATUS_LABELS[value] || value)+'</option>'
    ).join("");
    const due = task.due_at ? new Date(task.due_at).toLocaleDateString() : "No due date";
    const openAssignment = state.agentAssignments.find((item) => item.task_id === task.id && ["proposed","accepted"].includes(item.status));
    const assignedAgent = openAssignment ? state.agents.find((item) => item.id === openAssignment.agent_id) : null;
    const assignmentLabel = openAssignment ? (assignedAgent?.display_name || openAssignment.agent_name || "Agent") + " · " + openAssignment.status : "Unassigned";
    return '<article class="task-card" data-task-id="'+escapeHtml(task.id)+'"><div class="task-card-main"><div class="task-card-top"><span class="task-priority priority-'+escapeHtml(task.priority)+'">'+escapeHtml(task.priority.toUpperCase())+'</span><span class="task-created">'+escapeHtml(new Date(task.created_at).toLocaleDateString())+'</span></div><h3>'+escapeHtml(task.title)+'</h3>'+(task.description?'<p>'+escapeHtml(task.description)+'</p>':'')+'<div class="task-meta"><span>'+escapeHtml(workspace?.name || "Unassigned workspace")+'</span><span>'+escapeHtml(due)+'</span><span>Assigned: '+escapeHtml(assignmentLabel)+'</span></div></div><div class="task-card-actions"><label><span>STATUS</span><select data-task-status="'+escapeHtml(task.id)+'">'+options+'</select></label><button class="mini-button" type="button" data-task-assignment="'+escapeHtml(task.id)+'">Assignment</button><button class="mini-button" type="button" data-task-runs="'+escapeHtml(task.id)+'">Runs</button><button class="mini-button" type="button" data-task-events="'+escapeHtml(task.id)+'">Activity</button><button class="mini-button" type="button" data-task-dependencies="'+escapeHtml(task.id)+'">Dependencies</button><button class="mini-button" type="button" data-task-comments="'+escapeHtml(task.id)+'">Comments</button><button class="mini-button" type="button" data-save-task-template="'+escapeHtml(task.id)+'">Save template</button></div><div class="task-event-panel" data-task-event-panel="'+escapeHtml(task.id)+'" hidden></div></article>';
  }).join("") : '<div class="integration-empty">No tasks match this view. Create a task to start the central work register.</div>';
};
const renderTaskTemplates = () => {
  const target = $("#task-template-list");
  if (!target) return;
  target.innerHTML = state.taskTemplates.length ? state.taskTemplates.map((item) =>
    '<article class="task-template-card"><div><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.description || "No description")+'</p><small>'+escapeHtml(item.priority)+' priority · '+(item.due_offset_days === null ? "No due-date offset" : escapeHtml(String(item.due_offset_days))+" days after creation")+'</small></div><div class="task-template-actions"><button class="mini-button" type="button" data-use-task-template="'+escapeHtml(item.id)+'">Create task</button><button class="mini-button" type="button" data-delete-task-template="'+escapeHtml(item.id)+'">Delete</button></div></article>'
  ).join("") : '<div class="integration-empty">No saved templates yet. Save a task as a template to reuse its title, description, and priority.</div>';
};
const loadTasks = async () => {
  const notice = $("#tasks-notice");
  try {
    const [result, agents, assignments, templates] = await Promise.all([
      api("/api/tasks?limit=100"), api("/api/agents"), api("/api/agent-assignments"), api("/api/task-templates")
    ]);
    state.tasks = result.tasks || [];
    const workspaceFilter = $("#task-workspace-filter");
    const selectedWorkspace = workspaceFilter.value;
    workspaceFilter.innerHTML = '<option value="">All workspaces</option>' + state.projects.map((project) =>
      '<option value="'+escapeHtml(project.id)+'">'+escapeHtml(project.name)+'</option>'
    ).join("");
    workspaceFilter.value = selectedWorkspace;
    state.taskTemplates = templates.templates || [];
    renderTaskTemplates();
    state.agents = agents.agents || [];
    state.agentAssignments = assignments.assignments || [];
    renderTasks();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " If migration 0008 has not been approved and applied, the Task Engine database is not available yet.";
    $("#task-list").innerHTML = '<div class="integration-empty">Task Engine is not available until its database migration is applied.</div>';
  }
};
const AGENT_NEXT_STATUSES = {
  draft: ["draft", "available", "paused", "archived"],
  available: ["available", "paused", "archived"],
  paused: ["paused", "available", "archived"],
  archived: ["archived"]
};
const ASSIGNMENT_NEXT_STATUSES = {
  proposed: ["proposed", "accepted", "declined", "cancelled"],
  accepted: ["accepted", "completed", "cancelled"],
  declined: ["declined"],
  cancelled: ["cancelled"],
  completed: ["completed"]
};
const renderAgentEvents = () => {
  const container = $("#agent-events");
  container.innerHTML = state.agentEvents.length ? state.agentEvents.map((item) => {
    const details = JSON.stringify(item.details || {}).slice(0, 1200);
    const links = [item.task_id ? "Task: " + item.task_id : "", item.assignment_id ? "Assignment: " + item.assignment_id : ""].filter(Boolean).join(" · ");
    return '<article class="integration-row"><div><strong>'+escapeHtml(item.event_type)+'</strong><small>Agent: '+escapeHtml(item.agent_id || "—")+' · Actor: '+escapeHtml(item.actor_id || "—")+' · '+escapeHtml(item.created_at)+'</small>'+(links?'<small>'+escapeHtml(links)+'</small>':'')+'<details><summary>Event details</summary><small>'+escapeHtml(details)+'</small></details></div><span class="integration-state state-catalog">'+escapeHtml(item.task_id ? "TASK LINKED" : "PROFILE")+'</span></article>';
  }).join("") : '<div class="integration-empty">No workforce activity has been recorded.</div>';
  const more = $("#load-more-agent-events");
  if (more) more.hidden = !state.agentEventsHasMore;
};
const loadWorkforce = async () => {
  const notice = $("#workforce-notice");
  try {
    const [agents, assignments, events, performance, tasks, governanceResult] = await Promise.all([
      api("/api/agents"), api("/api/agent-assignments"), api("/api/agent-events?limit=50&offset=0"), api("/api/agent-performance"), api("/api/tasks?limit=100"), api("/api/agent-governance")
    ]);
    state.agents = agents.agents || [];
    state.agentAssignments = assignments.assignments || [];
    state.agentEvents = events.events || [];
    const agentPerformance = performance.agents || [];
    state.agentEventOffset = state.agentEvents.length;
    state.agentEventsHasMore = Boolean(events.page?.has_more);
    state.tasks = tasks.tasks || [];
    const governance = governanceResult.governance || { versions: [], permissions: [], trustAssessments: [], recoveryCases: [] };
    renderAgentGovernance(governance);
    const routingSelect = $("#task-routing-select");
    routingSelect.innerHTML = '<option value="">Choose a task</option>' + state.tasks.filter((task) => !["completed","cancelled"].includes(task.status)).map((task) => '<option value="'+escapeHtml(task.id)+'">'+escapeHtml(task.title)+' · '+escapeHtml(task.priority)+'</option>').join("");
    $("#task-routing-run").disabled = !state.tasks.some((task) => !["completed","cancelled"].includes(task.status));
    const openAssignments = state.agentAssignments.filter((item) => item.status === "proposed" || item.status === "accepted").length;
    $("#workforce-summary").innerHTML = [
      ["AGENTS", state.agents.length],
      ["AVAILABLE", state.agents.filter((item) => item.status === "available").length],
      ["OPEN ASSIGNMENTS", openAssignments],
      ["RECENT EVENTS", state.agentEvents.length]
    ].map(([label, value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#agent-performance").innerHTML = agentPerformance.length ? agentPerformance.map((item) => {
      const rate = item.completion_rate === null ? "Not enough resolved assignments" : Number(item.completion_rate).toFixed(1) + "%";
      return '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+'</strong><small>'+escapeHtml(item.agent_status.toUpperCase())+' · '+escapeHtml(item.total_assignments)+' total · '+escapeHtml(item.open_assignments)+' open · '+escapeHtml(item.completed_assignments)+' completed</small><small>Declined: '+escapeHtml(item.declined_assignments)+' · Cancelled: '+escapeHtml(item.cancelled_assignments)+' · Resolved: '+escapeHtml(item.resolved_assignments)+'</small><small>Last assignment activity: '+escapeHtml(item.last_assignment_activity || "No assignment activity")+'</small></div><span class="integration-state state-catalog">'+escapeHtml(rate)+'</span></article>';
    }).join("") : '<div class="integration-empty">No agent profiles are available for performance reporting.</div>';
    $("#agent-directory").innerHTML = state.agents.length ? state.agents.map((agent) => {
      let capabilities = [];
      try { capabilities = JSON.parse(agent.capabilities_json || "[]"); } catch { capabilities = []; }
      const options = (AGENT_NEXT_STATUSES[agent.status] || [agent.status]).map((value) =>
        '<option value="'+value+'" '+(value===agent.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>'
      ).join("");
      const assignmentCount = state.agentAssignments.filter((item) => item.agent_id === agent.id && ["proposed","accepted"].includes(item.status)).length;
      return '<article class="agent-card"><div class="agent-card-top"><span class="agent-type">'+escapeHtml(agent.agent_type.toUpperCase())+'</span><span class="integration-state state-'+escapeHtml(agent.status)+'">'+escapeHtml(agent.status.toUpperCase())+'</span></div><h3>'+escapeHtml(agent.display_name)+'</h3><strong class="agent-role">'+escapeHtml(agent.role)+'</strong>'+(agent.description?'<p>'+escapeHtml(agent.description)+'</p>':'')+'<div class="agent-capabilities">'+capabilities.map((value)=>'<span>'+escapeHtml(value)+'</span>').join("")+'</div><div class="agent-meta"><span>Mode: '+escapeHtml(agent.operating_mode.replaceAll("_"," "))+'</span><span>Open assignments: '+assignmentCount+'</span></div>'+(agent.provider_key||agent.model_key?'<div class="agent-meta"><span>Provider: '+escapeHtml(agent.provider_key||"Not set")+'</span><span>Model: '+escapeHtml(agent.model_key||"Not set")+'</span></div>':'')+'<div class="agent-card-actions"><label><span>PROFILE STATUS</span><select data-agent-status="'+escapeHtml(agent.id)+'">'+options+'</select></label></div></article>';
    }).join("") : '<div class="integration-empty">No agent profiles registered. Create a profile to define a role and its boundaries.</div>';
    $("#agent-assignments").innerHTML = state.agentAssignments.length ? state.agentAssignments.map((item) => {
      const task = state.tasks.find((candidate) => candidate.id === item.task_id);
      const options = (ASSIGNMENT_NEXT_STATUSES[item.status] || [item.status]).map((value) =>
        '<option value="'+value+'" '+(value===item.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>'
      ).join("");
      return '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+'</strong><small>'+escapeHtml(task?.title || item.task_id)+' · '+escapeHtml(item.notes || "No assignment notes")+'</small></div><label class="assignment-status-label"><span>ASSIGNMENT</span><select data-assignment-status="'+escapeHtml(item.id)+'">'+options+'</select></label></article>';
    }).join("") : '<div class="integration-empty">No task assignments have been proposed.</div>';
    renderAgentEvents();
    filterWorkforce();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " If migrations 0008–0009 have not been approved and applied, Task Engine or Workforce data is not available yet.";
  }
};
const renderTaskRoutingPreview = (routing) => {
  const candidates = routing.candidates || [];
  $("#task-routing-results").innerHTML = '<div class="integration-summary">'+[
    ["AVAILABLE CANDIDATES", routing.candidate_count],
    ["SUGGESTED AGENT", routing.suggested_agent_id ? (candidates.find((item) => item.agent_id === routing.suggested_agent_id)?.agent_name || "Selected") : "No capability match"],
    ["AUTOMATIC ASSIGNMENT", "DISABLED"]
  ].map(([label,value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("")+'</div>' +
  (candidates.length ? candidates.map((item) => '<article class="project-impact-row"><div><strong>'+escapeHtml(item.agent_name)+(item.recommended?' · Suggested':'')+'</strong><small>'+escapeHtml(item.role)+' · '+escapeHtml(item.open_assignments)+' open assignments · Match score '+escapeHtml(item.match_score)+'</small><small>Matched capabilities: '+escapeHtml(item.matched_capabilities.length ? item.matched_capabilities.join(", ") : "None")+'</small><small>'+escapeHtml(item.recommendation_reason)+'</small></div><span class="integration-state '+(item.recommended?'state-attention':'state-catalog')+'">'+(item.recommended?'SUGGESTED':'CANDIDATE')+'</span></article>').join("") : '<div class="integration-empty">No available agents are registered. Create and activate an agent profile before comparing routing candidates.</div>');
};
const runTaskRoutingPreview = async () => {
  const taskId = $("#task-routing-select").value;
  const notice = $("#task-routing-notice");
  if (!taskId) { notice.textContent = "Choose a task before previewing routing."; return; }
  const button = $("#task-routing-run");
  button.disabled = true;
  notice.textContent = "Comparing declared capabilities and owner-scoped open workload…";
  $("#task-routing-results").innerHTML = "";
  try {
    const result = await api("/api/tasks/"+encodeURIComponent(taskId)+"/routing-preview");
    renderTaskRoutingPreview(result.routing);
    notice.textContent = "Preview completed at "+new Date(result.routing.generated_at).toLocaleString()+". No assignment was created; execution and automatic routing remain disabled.";
  } catch (error) {
    notice.textContent = "Routing preview unavailable: "+error.message;
  } finally { button.disabled = false; }
};
$("#task-routing-run").addEventListener("click", runTaskRoutingPreview);
$("#task-routing-select").addEventListener("change", () => {
  $("#task-routing-run").disabled = !$("#task-routing-select").value;
  $("#task-routing-results").innerHTML = "";
  $("#task-routing-notice").textContent = "Preview uses declared capability matches and current open assignment counts only.";
});
const renderAgentGovernance = (governance) => {
  const agentOptions = '<option value="">Choose agent</option>' + state.agents.map((agent) =>
    '<option value="'+escapeHtml(agent.id)+'">'+escapeHtml(agent.display_name)+'</option>'
  ).join("");
  document.querySelectorAll("[data-governance-agent]").forEach((select) => {
    const selected = select.value;
    select.innerHTML = agentOptions;
    if (state.agents.some((agent) => agent.id === selected)) select.value = selected;
  });
  const assignmentSelect = $("#agent-recovery-form select[name=assignment_id]");
  if (assignmentSelect) assignmentSelect.innerHTML = '<option value="">No linked assignment</option>' + state.agentAssignments.map((item) =>
    '<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.agent_name)+' · '+escapeHtml(item.task_id)+' · '+escapeHtml(item.status)+'</option>'
  ).join("");
  const versions = governance.versions || [];
  $("#agent-governance-versions").innerHTML = versions.length ? versions.map((item) => {
    let snapshot = {};
    try { snapshot = JSON.parse(item.profile_snapshot_json || "{}"); } catch {}
    const currentAgent = state.agents.find((agent) => agent.id === item.agent_id);
    let snapshotCapabilities = [];
    let currentCapabilities = [];
    try { snapshotCapabilities = JSON.parse(snapshot.capabilities_json || "[]"); } catch {}
    try { currentCapabilities = JSON.parse(currentAgent?.capabilities_json || "[]"); } catch {}
    const comparisons = [
      ["Display name", snapshot.display_name, currentAgent?.display_name],
      ["Role", snapshot.role, currentAgent?.role],
      ["Description", snapshot.description, currentAgent?.description],
      ["Capabilities", Array.isArray(snapshotCapabilities) ? snapshotCapabilities.join(", ") : "", Array.isArray(currentCapabilities) ? currentCapabilities.join(", ") : ""]
    ].filter(([, before, after]) => String(before ?? "") !== String(after ?? ""));
    const comparison = currentAgent
      ? '<details class="agent-version-diff"><summary>Compare with current ('+comparisons.length+' changed)</summary>'+(comparisons.length ? comparisons.map(([label,before,after])=>'<div class="agent-version-diff-row"><strong>'+escapeHtml(label)+'</strong><small>Version: '+escapeHtml(before ?? "—")+'</small><small>Current: '+escapeHtml(after ?? "—")+'</small></div>').join("") : '<small>This version matches the current editable profile fields.</small>')+'</details>'
      : "";
    return '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+' · v'+escapeHtml(item.version_number)+'</strong><small>'+escapeHtml(snapshot.role || "Profile snapshot")+' · '+escapeHtml(item.change_note || "")+'</small><small>Created '+escapeHtml(item.created_at)+' by '+escapeHtml(item.created_by)+'</small>'+comparison+'</div><div><span class="integration-state state-catalog">IMMUTABLE</span><button class="mini-button" type="button" data-restore-agent-version="'+escapeHtml(item.id)+'" data-restore-agent="'+escapeHtml(item.agent_id)+'" data-version-number="'+escapeHtml(item.version_number)+'">Restore as new version</button></div></article>';
  }).join("") : '<div class="integration-empty">No profile versions are recorded.</div>';
  const permissions = governance.permissions || [];
  $("#agent-governance-permissions").innerHTML = permissions.length ? permissions.map((item) => {
    const review = item.status === "requested"
      ? '<button class="mini-button" type="button" data-agent-permission-review="'+escapeHtml(item.id)+'" data-next-status="approved">Approve safe scope</button><button class="mini-button" type="button" data-agent-permission-review="'+escapeHtml(item.id)+'" data-next-status="blocked">Block</button>'
      : "";
    const revoke = item.status === "approved" ? '<button class="mini-button" type="button" data-agent-permission-review="'+escapeHtml(item.id)+'" data-next-status="revoked">Revoke</button>' : "";
    return '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+' · '+escapeHtml(item.permission_key)+'</strong><small>'+escapeHtml(item.justification)+'</small><small>Requested by '+escapeHtml(item.created_by)+' · '+escapeHtml(item.status.toUpperCase())+'</small></div><div>'+review+revoke+'<span class="integration-state state-catalog">NOT EFFECTIVE</span></div></article>';
  }).join("") : '<div class="integration-empty">No permission requests.</div>';
  const trust = governance.trustAssessments || [];
  $("#agent-governance-trust").innerHTML = trust.length ? trust.map((item) =>
    '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+' · '+escapeHtml(item.decision.toUpperCase())+'</strong><small>Risk: '+escapeHtml(item.risk_level)+' · Identity '+(item.identity_verified?"checked":"unchecked")+' · Profile '+(item.profile_reviewed?"checked":"unchecked")+' · Capabilities '+(item.capabilities_reviewed?"checked":"unchecked")+' · Permissions '+(item.permissions_reviewed?"checked":"unchecked")+' · History '+(item.history_reviewed?"checked":"unchecked")+'</small><small>'+escapeHtml(item.rationale)+' · Assessed by '+escapeHtml(item.assessed_by)+'</small></div></article>'
  ).join("") : '<div class="integration-empty">No trust assessments recorded.</div>';
  const cases = governance.recoveryCases || [];
  $("#agent-governance-recovery").innerHTML = cases.length ? cases.map((item) => {
    const options = (item.status === "open" ? ["open","investigating","closed"] : item.status === "investigating" ? ["investigating","retry_planned","resolved","closed"] : item.status === "retry_planned" ? ["retry_planned","investigating","resolved","closed"] : [item.status])
      .map((value) => '<option value="'+value+'" '+(value===item.status?"selected":"")+'>'+escapeHtml(value.replaceAll("_"," ").toUpperCase())+'</option>').join("");
    return '<article class="integration-row"><div><strong>'+escapeHtml(item.agent_name)+' · '+escapeHtml(item.failure_category)+'</strong><small>'+escapeHtml(item.summary)+'</small><small>'+escapeHtml(item.resolution_note || "No resolution note")+' · Updated '+escapeHtml(item.updated_at)+'</small></div><label class="assignment-status-label"><span>RECOVERY PLAN</span><select data-agent-recovery-status="'+escapeHtml(item.id)+'">'+options+'</select></label></article>';
  }).join("") : '<div class="integration-empty">No failure recovery cases.</div>';
};
const filterWorkforce = () => {
  const query = state.query.trim().toLowerCase();
  for (const selector of ["#agent-directory", "#agent-performance", "#agent-assignments", "#agent-events", "#agent-governance-versions", "#agent-governance-permissions", "#agent-governance-trust", "#agent-governance-recovery"]) {
    const container = $(selector);
    for (const item of container.children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  }
};
const renderKnowledge = () => {
  const query = state.query.trim().toLowerCase();
  const rows = state.knowledge.filter((item) =>
    !query || [item.title, item.description, item.source_type, item.status, item.tags_json].join(" ").toLowerCase().includes(query)
  );
  $("#knowledge-count").textContent = rows.length + (rows.length === 1 ? " document" : " documents");
  $("#knowledge-list").innerHTML = rows.length ? rows.map((item) => {
    let tags = [];
    try { tags = JSON.parse(item.tags_json || "[]"); } catch { tags = []; }
    const statusOptions = (item.status === "draft" ? ["draft","published","archived"] : item.status === "published" ? ["published","draft","archived"] : ["archived","draft"])
      .map((value) => '<option value="'+value+'" '+(value===item.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>').join("");
    const link = item.source_url ? '<a class="knowledge-source-link" href="'+escapeHtml(item.source_url)+'" target="_blank" rel="noopener noreferrer">Open HTTPS reference ↗</a>' : "";
    return '<article class="knowledge-card" data-knowledge-id="'+escapeHtml(item.id)+'"><div class="knowledge-card-top"><span class="knowledge-type">'+escapeHtml(item.source_type.toUpperCase())+'</span><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></div><h3>'+escapeHtml(item.title)+'</h3>'+(item.description?'<p>'+escapeHtml(item.description)+'</p>':'')+'<div class="knowledge-tags">'+tags.map((tag)=>'<span>'+escapeHtml(tag)+'</span>').join("")+'</div><div class="knowledge-card-footer"><span>Version '+escapeHtml(item.current_version)+' · Updated '+escapeHtml(item.updated_at)+'</span>'+link+'</div><div class="knowledge-card-actions"><button class="mini-button" type="button" data-knowledge-edit="'+escapeHtml(item.id)+'">Open / edit</button><button class="mini-button" type="button" data-knowledge-versions="'+escapeHtml(item.id)+'">Version history</button><label><span>STATUS</span><select data-knowledge-status="'+escapeHtml(item.id)+'">'+statusOptions+'</select></label></div><div class="knowledge-version-panel" data-knowledge-panel="'+escapeHtml(item.id)+'" hidden></div></article>';
  }).join("") : '<div class="integration-empty">No Knowledge documents match this view. Create a note or save an HTTPS reference.</div>';
};
const loadKnowledgeIndexStatus = async () => {
  const panel = $("#knowledge-index-status");
  const button = $("#knowledge-index-maintain");
  try {
    const result = await api("/api/knowledge/index/status");
    const index = result.index;
    panel.textContent = index.ready
      ? "Search index verified: " + index.verified_documents + " of " + index.total_documents + " documents. Verified indexed search is active for this owner; if the index is not ready, search safely falls back to the existing database search."
      : index.pending_documents + " documents still need indexing or verification. The existing safe search remains active.";
    button.disabled = false;
  } catch {
    panel.textContent = "Search index maintenance is unavailable until migration 0025 is applied. Existing Knowledge search remains available.";
    button.disabled = true;
  }
};
const maintainKnowledgeIndex = async () => {
  const button = $("#knowledge-index-maintain");
  const panel = $("#knowledge-index-status");
  button.disabled = true;
  try {
    let cursor = "";
    while (true) {
      const result = await api("/api/knowledge/index/backfill", {
        method: "POST", body: JSON.stringify({ cursor, limit: 10 })
      });
      panel.textContent = "Indexing existing documents… " + result.processed + " processed in this batch.";
      if (result.complete) break;
      if (!result.next_cursor) throw new Error("Knowledge backfill cursor was not returned.");
      cursor = result.next_cursor;
    }
    cursor = "";
    while (true) {
      const result = await api("/api/knowledge/index/verify", {
        method: "POST", body: JSON.stringify({ cursor, limit: 10 })
      });
      panel.textContent = "Verifying indexed documents… " + result.verified + " verified, " + result.mismatched + " mismatched in this batch.";
      if (result.complete) break;
      if (!result.next_cursor) throw new Error("Knowledge verification cursor was not returned.");
      cursor = result.next_cursor;
    }
    const status = await api("/api/knowledge/index/status");
    const index = status.index;
    panel.textContent = index.ready
      ? "Search index verified: " + index.verified_documents + " of " + index.total_documents + " documents. Verified indexed search is active for this owner; if the index is not ready, search safely falls back to the existing database search."
      : index.pending_documents + " documents remain unverified. Run maintenance again after resolving any concurrent document changes.";
  } catch (error) {
    panel.textContent = error.message + " Existing Knowledge search remains active.";
  } finally {
    button.disabled = false;
  }
};
const renderKnowledgeFreshness = (report) => {
  const summary = report.summary || {};
  $("#knowledge-freshness-summary").innerHTML = [
    ["PUBLISHED", summary.total_documents || 0],
    ["FRESH", summary.fresh_documents || 0],
    ["REVIEW SOON · 60+ DAYS", summary.aging_documents || 0],
    ["STALE · 90+ DAYS", summary.stale_documents || 0]
  ].map(([label,value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
  const items = report.review_queue || [];
  $("#knowledge-freshness-list").innerHTML = items.length ? items.map((item) =>
    '<article class="integration-row"><div><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.source_type)+' · Version '+escapeHtml(item.current_version)+' · Updated '+escapeHtml(item.updated_at)+'</small><small>'+escapeHtml(item.days_since_update)+' days since update · '+escapeHtml(item.freshness.toUpperCase())+'</small></div><button class="secondary-button" type="button" data-knowledge-edit="'+escapeHtml(item.id)+'">Review document</button></article>'
  ).join("") : '<div class="integration-empty">No published documents need a freshness review.</div>';
  if (report.review_queue_truncated) $("#knowledge-freshness-list").insertAdjacentHTML("beforeend", '<p class="field-help">Showing the 25 oldest documents in the review queue. Summary counts include all published documents.</p>');
};

const loadKnowledgeHistoryAnalysis = async () => {
  const days = Number($("#knowledge-history-days").value || 30);
  const result = await api("/api/knowledge/history-analysis?days=" + encodeURIComponent(days));
  const analysis = result.analysis || {};
  const summary = analysis.summary || {};
  $("#knowledge-history-summary").innerHTML = [
    ["VERSIONS · "+(analysis.window_days || days)+" DAYS", summary.total_versions || 0],
    ["EDITED DOCUMENTS", summary.edited_documents || 0],
    ["AUDIT EVENTS", summary.total_events || 0],
    ["STALE DOCUMENTS · 90D", summary.stale_documents || 0]
  ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
  $("#knowledge-history-trend").innerHTML = (analysis.daily || []).length
    ? analysis.daily.map((row)=>'<div class="automation-version-row"><strong>'+escapeHtml(row.day)+'</strong><small>'+escapeHtml(row.versions)+' versions · '+escapeHtml(row.documents_edited)+' documents edited</small></div>').join("")
    : '<p class="field-help">No document versions were recorded in this window.</p>';
  $("#knowledge-history-events").innerHTML = (analysis.event_types || []).length
    ? analysis.event_types.map((row)=>'<div class="automation-version-row"><strong>'+escapeHtml(row.event_type.replaceAll("_"," ").replaceAll("."," · ").toUpperCase())+'</strong><small>'+escapeHtml(row.count)+' events</small></div>').join("")
    : '<p class="field-help">No audit events were recorded in this window.</p>';
  $("#knowledge-history-changed").innerHTML = (analysis.most_changed || []).length
    ? analysis.most_changed.map((row)=>'<div class="automation-version-row"><strong>'+escapeHtml(row.title)+'</strong><small>'+escapeHtml(row.versions)+' versions · last changed '+escapeHtml(row.last_changed)+'</small></div>').join("")
    : '<p class="field-help">No documents changed in this window.</p>';
  $("#knowledge-history-stale").innerHTML = (analysis.stale || []).length
    ? analysis.stale.map((row)=>'<div class="automation-version-row"><strong>'+escapeHtml(row.title)+'</strong><small>'+escapeHtml(row.status.toUpperCase())+' · last updated '+escapeHtml(row.updated_at)+'</small></div>').join("")
    : '<p class="field-help">No non-archived documents are older than 90 days.</p>';
};
$("#knowledge-history-days").addEventListener("change", () => {
  loadKnowledgeHistoryAnalysis().catch((error) => {
    $("#knowledge-history-trend").textContent = "Historical analysis unavailable: " + error.message;
  });
});
const loadKnowledgeGraph = async () => {
  const result = await api("/api/knowledge/graph");
  const graph = result.graph || {};
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const options = nodes.map((node) => '<option value="'+escapeHtml(node.id)+'">'+escapeHtml(node.title)+' · '+escapeHtml(node.status)+'</option>').join("");
  $("#knowledge-relationship-source").innerHTML = '<option value="">Choose source document</option>'+options;
  $("#knowledge-relationship-target").innerHTML = '<option value="">Choose target document</option>'+options;
  const form = $("#knowledge-relationship-form");
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = nodes.length < 2;
  $("#knowledge-graph").innerHTML = edges.length ? edges.map((edge) =>
    '<article class="integration-row"><div><strong>'+escapeHtml(edge.source_title)+' → '+escapeHtml(edge.target_title)+'</strong><small>'+escapeHtml(edge.relationship_type.replaceAll("_"," ").toUpperCase())+(edge.description?' · '+escapeHtml(edge.description):'')+'</small><small>Created '+escapeHtml(edge.created_at)+'</small></div><button class="mini-button" type="button" data-delete-knowledge-relationship="'+escapeHtml(edge.id)+'">Remove link</button></article>'
  ).join("") : '<div class="integration-empty">No relationships yet. Choose two documents to create an explicit link.</div>';
  if (graph.nodes_truncated || graph.edges_truncated) {
    $("#knowledge-graph").insertAdjacentHTML("beforeend", '<p class="field-help">This graph is bounded to 200 documents and 500 relationships. Refine the document library or load a narrower workspace before interpreting it as complete.</p>');
  }
};
const loadKnowledge = async () => {
  loadKnowledgeGaps();
  const notice = $("#knowledge-notice");
  try {
    const status = $("#knowledge-status-filter").value;
    const query = encodeURIComponent(state.query.trim());
    const result = await api("/api/knowledge?limit=100&q="+query+(status?"&status="+encodeURIComponent(status):""));
    state.knowledge = result.documents || [];
    renderKnowledge();
    try { await loadKnowledgeGraph(); }
    catch (graphError) { $("#knowledge-graph").innerHTML = '<div class="integration-empty">Knowledge graph unavailable: '+escapeHtml(graphError.message)+'</div>'; }
    try { await loadKnowledgeHistoryAnalysis(); }
    catch (historyError) { $("#knowledge-history-trend").textContent = "Historical analysis unavailable: " + historyError.message; }
    notice.textContent = "";
    try {
      const freshness = await api("/api/knowledge/freshness");
      renderKnowledgeFreshness(freshness.freshness || {});
    } catch (freshnessError) {
      $("#knowledge-freshness-summary").innerHTML = '<div class="integration-empty">Freshness report unavailable: '+escapeHtml(freshnessError.message)+'</div>';
      $("#knowledge-freshness-list").innerHTML = "";
    }
    await loadKnowledgeIndexStatus();
  } catch (error) {
    notice.textContent = error.message + " If migration 0010 has not been approved and applied, the Knowledge library is not available yet.";
    $("#knowledge-list").innerHTML = '<div class="integration-empty">Knowledge library is not available until its database migration is applied.</div>';
  }
};
const openKnowledgeEditor = async (documentId = null) => {
  const form = $("#knowledge-form");
  form.reset();
  form.dataset.mode = documentId ? "edit" : "create";
  delete form.dataset.id;
  $("#knowledge-dialog-title").textContent = documentId ? "Edit document" : "New document";
  if (documentId) {
    try {
      const result = await api("/api/knowledge/" + encodeURIComponent(documentId));
      const doc = result.document;
      form.elements.title.value = doc.title;
      form.elements.description.value = doc.description;
      form.elements.content.value = doc.content;
      form.elements.source_type.value = doc.source_type;
      form.elements.source_url.value = doc.source_url || "";
      let tags = [];
      try { tags = JSON.parse(doc.tags_json || "[]"); } catch { tags = []; }
      form.elements.tags.value = tags.join(", ");
      form.dataset.id = doc.id;
    } catch (error) { $("#knowledge-notice").textContent = error.message; return; }
  }
  knowledgeDialog.showModal();
};
const renderMonitoringIncidents = (incidents) => {
  $("#monitoring-incidents").innerHTML = incidents.length ? incidents.map((incident) => {
    const actions = incident.status === "open"
      ? '<button class="secondary-button" type="button" data-incident-status="acknowledged" data-incident-id="'+escapeHtml(incident.id)+'">Acknowledge</button><button class="secondary-button" type="button" data-incident-status="resolved" data-incident-id="'+escapeHtml(incident.id)+'">Resolve</button>'
      : incident.status === "acknowledged"
        ? '<button class="secondary-button" type="button" data-incident-status="resolved" data-incident-id="'+escapeHtml(incident.id)+'">Resolve</button>'
        : "";
    return '<article class="monitoring-incident"><div class="monitoring-incident-top"><span class="monitoring-severity severity-'+escapeHtml(incident.severity)+'">'+escapeHtml(incident.severity.toUpperCase())+'</span><span class="integration-state state-'+escapeHtml(incident.status)+'">'+escapeHtml(incident.status.toUpperCase())+'</span></div><h4>'+escapeHtml(incident.issue_code.replaceAll("_"," "))+'</h4><p>'+escapeHtml(incident.summary)+'</p><small>First seen '+escapeHtml(new Date(incident.first_seen_at+"Z").toLocaleString())+' · Last seen '+escapeHtml(new Date(incident.last_seen_at+"Z").toLocaleString())+' · Count '+escapeHtml(incident.occurrence_count)+'</small><div class="monitoring-incident-actions">'+actions+'<button class="secondary-button" type="button" data-incident-events="'+escapeHtml(incident.id)+'">Event history</button></div><div id="incident-events-'+escapeHtml(incident.id)+'" class="monitoring-incident-events" hidden></div></article>';
  }).join("") : '<div class="integration-empty">No incidents recorded yet. Use “Evaluate & record incidents” to persist the current health signals.</div>';
};
const loadEmergencyOperations = async () => {
  const notice = $("#emergency-notice");
  notice.textContent = "Loading owner-scoped incident and approval signals…";
  try {
    const [monitoringResult, incidentResult, approvalResult] = await Promise.all([
      api("/api/monitoring/overview"),
      api("/api/monitoring/incidents"),
      api("/api/approvals")
    ]);
    const monitoring = monitoringResult.monitoring;
    const incidents = (incidentResult.incidents || []).filter((incident) => incident.status === "open" || incident.status === "acknowledged");
    const now = Date.now();
    const pendingApprovals = (approvalResult.approvals || []).filter((approval) =>
      approval.status === "pending" && Date.parse(approval.expires_at) > now
    );
    const criticalSignals = (monitoring.issues || []).filter((issue) => issue.severity === "critical").reduce((sum, issue) => sum + Number(issue.count || 0), 0);
    const summary = [
      ["MONITORING STATUS", String(monitoring.status || "unknown").toUpperCase()],
      ["ACTIVE INCIDENTS", incidents.length],
      ["CRITICAL SIGNALS", criticalSignals],
      ["PENDING APPROVALS", pendingApprovals.length],
      ["FAILED TASK RUNS · 24H", monitoring.checks.failedTaskRuns24h],
      ["OVERDUE TASKS", monitoring.checks.overdueTasks]
    ];
    $("#emergency-summary").innerHTML = summary.map(([label, value]) =>
      '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>'
    ).join("");
    $("#emergency-incidents").innerHTML = incidents.length ? incidents.map((incident) =>
      '<article class="monitoring-incident"><div class="monitoring-incident-top"><span class="monitoring-severity severity-'+escapeHtml(incident.severity)+'">'+escapeHtml(String(incident.severity).toUpperCase())+'</span><span class="integration-state state-'+escapeHtml(incident.status)+'">'+escapeHtml(String(incident.status).toUpperCase())+'</span></div><h4>'+escapeHtml(incident.issue_code.replaceAll("_"," "))+'</h4><p>'+escapeHtml(incident.summary)+'</p><small>Occurrences: '+escapeHtml(incident.occurrence_count)+' · Last seen '+escapeHtml(new Date(incident.last_seen_at+"Z").toLocaleString())+'</small><div class="monitoring-incident-actions"><button class="secondary-button" type="button" data-view="monitoring">Open incident controls</button></div></article>'
    ).join("") : '<div class="integration-empty">No open or acknowledged incidents.</div>';
    $("#emergency-approvals").innerHTML = pendingApprovals.length ? pendingApprovals.map((approval) =>
      '<article class="integration-row"><div><strong>'+escapeHtml(approval.action.replaceAll("_"," "))+'</strong><small>'+escapeHtml(approval.target_type)+' · '+escapeHtml(approval.target_id)+' · '+escapeHtml(approval.environment)+'</small><small>Risk: '+escapeHtml(approval.risk_level)+' · Expires '+escapeHtml(new Date(approval.expires_at).toLocaleString())+'</small></div><span class="integration-state state-pending">PENDING</span></article>'
    ).join("") : '<div class="integration-empty">No unexpired pending approvals.</div>';
    notice.textContent = "Signals refreshed at "+new Date(monitoring.generatedAt).toLocaleString()+". All actions remain manual and owner-controlled.";
  } catch (error) {
    notice.textContent = "Emergency operations data is unavailable: "+error.message+". Open Monitoring or Approvals to inspect each source directly.";
    $("#emergency-summary").innerHTML = '<div class="integration-empty">Operational signals could not be loaded.</div>';
    $("#emergency-incidents").innerHTML = '<div class="integration-empty">Incident data unavailable.</div>';
    $("#emergency-approvals").innerHTML = '<div class="integration-empty">Approval data unavailable.</div>';
  }
};
const loadMonitoring = async () => {
  loadApplicationPerformance();
  loadInfrastructureWatches();
  loadErrorTracking();
  loadRootCauseInvestigations();
  loadReliabilityObjectives();
  loadRegressionAlerts();
  loadPostReleaseVerifications();
  const notice = $("#monitoring-notice");
  try {
    const [result, incidentResult] = await Promise.all([
      api("/api/monitoring/overview"),
      api("/api/monitoring/incidents")
    ]);
    state.monitoring = result.monitoring;
    renderMonitoringIncidents(incidentResult.incidents || []);
    const data = state.monitoring;
    const labels = { healthy: "All monitored checks are clear", attention: "Some operational checks need attention", degraded: "One or more provider sync checks are failing" };
    $("#monitoring-status").className = "monitoring-status state-"+escapeHtml(data.status);
    $("#monitoring-status").innerHTML = '<strong>'+escapeHtml(data.status.toUpperCase())+'</strong><span>'+escapeHtml(labels[data.status] || "Monitoring status")+'</span>';
    const checks = data.checks;
    $("#monitoring-checks").innerHTML = [
      ["PROVIDER ISSUES",checks.providerConnectionsNeedingAttention],
      ["FAILED SYNCS",checks.failedProviderSyncs],
      ["FAILED RUNS · 24H",checks.failedTaskRuns24h],
      ["OVERDUE TASKS",checks.overdueTasks]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#monitoring-issues").innerHTML = data.issues.length ? data.issues.map((issue)=>
      '<article class="monitoring-issue"><div><span class="monitoring-severity severity-'+escapeHtml(issue.severity)+'">'+escapeHtml(issue.severity.toUpperCase())+'</span><strong>'+escapeHtml(issue.code.replaceAll("_"," "))+'</strong><p>'+escapeHtml(issue.summary)+'</p></div><strong class="monitoring-count">'+escapeHtml(issue.count)+'</strong></article>'
    ).join("") : '<div class="integration-empty">No active health signals. All monitored checks are clear.</div>';
    $("#monitoring-generated").textContent = "Checked " + new Date(data.generatedAt).toLocaleString();
    filterMonitoring();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Provider and operational migrations must be available before monitoring can report all checks.";
  }
};
const filterMonitoring = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#monitoring-issues").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const analyticsGroups = [
  ["Tasks by status", "tasksByStatus", "status"],
  ["Tasks by priority", "tasksByPriority", "priority"],
  ["Agents by status", "agentsByStatus", "status"],
  ["Knowledge documents", "knowledgeByStatus", "status"],
  ["Orchestration plans", "plansByStatus", "status"],
  ["Task runs", "runsByStatus", "status"],
  ["Provider connections", "connectionsByProvider", "provider_key"],
  ["Discovered resources", "resourcesByProvider", "provider_key"]
];
const analyticsChartPalette = ["#5eead4", "#60a5fa", "#a78bfa", "#f0abfc", "#fbbf24", "#fb7185"];
const renderAnalyticsCharts = (analytics, snapshots, targets = {}) => {
  const statusRows = (analytics?.tasksByStatus || []).map((row) => ({
    label: String(row.status || "unknown").replaceAll("_", " "),
    value: Math.max(0, Number(row.count || 0))
  })).sort((a, b) => b.value - a.value);
  const barTarget = $(targets.bar || "#analytics-status-bar");
  const donutTarget = $(targets.donut || "#analytics-status-donut");
  const trendTarget = $(targets.trend || "#analytics-history-line");
  if (barTarget) {
    if (!statusRows.length || statusRows.every((row) => row.value === 0)) {
      barTarget.innerHTML = '<div class="integration-empty">No task status records are available yet.</div>';
    } else {
      const max = Math.max(1, ...statusRows.map((row) => row.value));
      const height = Math.max(120, statusRows.length * 38 + 18);
      const bars = statusRows.map((row, index) => {
        const y = 12 + index * 38;
        const width = row.value / max * 280;
        return '<text x="0" y="'+(y+15)+'" class="chart-label">'+escapeHtml(row.label)+'</text>' +
          '<rect x="142" y="'+y+'" width="280" height="18" rx="4" class="chart-track"></rect>' +
          '<rect x="142" y="'+y+'" width="'+width.toFixed(2)+'" height="18" rx="4" fill="'+analyticsChartPalette[index % analyticsChartPalette.length]+'"></rect>' +
          '<text x="438" y="'+(y+15)+'" class="chart-value">'+escapeHtml(row.value)+'</text>';
      }).join("");
      barTarget.innerHTML = '<svg class="analytics-svg analytics-bar-svg" viewBox="0 0 480 '+height+'" role="img" aria-labelledby="task-status-bar-title task-status-bar-desc"><title id="task-status-bar-title">Tasks by status</title><desc id="task-status-bar-desc">Owner-scoped task counts grouped by current status.</desc>'+bars+'</svg>';
    }
  }
  if (donutTarget) {
    const total = statusRows.reduce((sum, row) => sum + row.value, 0);
    if (!total) {
      donutTarget.innerHTML = '<div class="integration-empty">No task records are available for a status breakdown.</div>';
    } else {
      const radius = 58, circumference = 2 * Math.PI * radius;
      let offset = 0;
      const segments = statusRows.map((row, index) => {
        const length = row.value / total * circumference;
        const circle = '<circle cx="88" cy="88" r="'+radius+'" fill="none" stroke="'+analyticsChartPalette[index % analyticsChartPalette.length]+'" stroke-width="18" stroke-dasharray="'+length.toFixed(2)+' '+(circumference-length).toFixed(2)+'" stroke-dashoffset="'+(-offset).toFixed(2)+'"></circle>';
        offset += length;
        return circle;
      }).join("");
      const legend = statusRows.map((row, index) => '<div class="chart-legend-item"><span style="--legend-color:'+analyticsChartPalette[index % analyticsChartPalette.length]+'"></span><span>'+escapeHtml(row.label)+'</span><strong>'+escapeHtml(row.value)+'</strong></div>').join("");
      donutTarget.innerHTML = '<div class="analytics-donut-layout"><svg class="analytics-svg analytics-donut-svg" viewBox="0 0 176 176" role="img" aria-labelledby="task-status-donut-title task-status-donut-desc"><title id="task-status-donut-title">Task status mix</title><desc id="task-status-donut-desc">The '+total+' tasks are distributed across '+statusRows.length+' statuses.</desc><circle cx="88" cy="88" r="'+radius+'" class="chart-donut-track"></circle><g transform="rotate(-90 88 88)">'+segments+'</g><text x="88" y="84" text-anchor="middle" class="chart-donut-total">'+escapeHtml(total)+'</text><text x="88" y="102" text-anchor="middle" class="chart-donut-caption">TASKS</text></svg><div class="chart-legend">'+legend+'</div></div>';
    }
  }
  if (trendTarget) {
    const rangeDays = Math.max(1, Math.min(90, Number($(targets.range || "#analytics-trend-range")?.value || 90)));
    const cutoff = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
    const selectedSnapshots = (snapshots || []).filter((item) => {
      const raw = String(item.captured_at || "");
      const capturedAt = new Date(raw.includes("T") ? raw : raw.replace(" ", "T") + "Z").getTime();
      return Number.isFinite(capturedAt) && capturedAt >= cutoff;
    });
    const ordered = [...selectedSnapshots].sort((a, b) => String(a.captured_at).localeCompare(String(b.captured_at)));
    if (ordered.length < 2) {
      trendTarget.innerHTML = '<div class="chart-empty"><strong>Not enough snapshots in this range.</strong><span>Choose a longer range or capture at least two analytics snapshots at different times.</span></div>';
    } else {
      const series = [
        { key: "tasks", label: "Total tasks", color: analyticsChartPalette[0] },
        { key: "openTasks", label: "Open tasks", color: analyticsChartPalette[1] },
        { key: "activityEvents7d", label: "Activity · 7 days", color: analyticsChartPalette[2] }
      ];
      const values = ordered.flatMap((item) => series.map((line) => Math.max(0, Number(item.metrics?.totals?.[line.key] || 0))));
      const max = Math.max(1, ...values);
      const xAt = (index) => 44 + (index / (ordered.length - 1)) * 480;
      const yAt = (value) => 150 - (value / max) * 116;
      const grid = [0, 0.5, 1].map((ratio) => {
        const y = 150 - ratio * 116;
        return '<line x1="44" y1="'+y+'" x2="524" y2="'+y+'" class="chart-grid-line"></line><text x="34" y="'+(y+4)+'" text-anchor="end" class="chart-axis-label">'+Math.round(max*ratio)+'</text>';
      }).join("");
      const lines = series.map((line) => {
        const points = ordered.map((item, index) => xAt(index)+","+yAt(Math.max(0,Number(item.metrics?.totals?.[line.key]||0))).toFixed(2)).join(" ");
        const dots = ordered.map((item, index) => '<circle cx="'+xAt(index)+'" cy="'+yAt(Math.max(0,Number(item.metrics?.totals?.[line.key]||0))).toFixed(2)+'" r="3" fill="'+line.color+'"></circle>').join("");
        return '<polyline points="'+points+'" fill="none" stroke="'+line.color+'" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></polyline>'+dots;
      }).join("");
      const first = ordered[0].captured_at, last = ordered[ordered.length-1].captured_at;
      const formatDate = (value) => { const date = new Date(String(value).includes("T") ? value : String(value).replace(" ","T")+"Z"); return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined,{month:"short",day:"numeric"}); };
      const legend = series.map((line) => '<div class="chart-legend-item"><span style="--legend-color:'+line.color+'"></span><span>'+line.label+'</span></div>').join("");
      trendTarget.innerHTML = '<svg class="analytics-svg analytics-line-svg" viewBox="0 0 550 180" role="img" aria-labelledby="workspace-trend-title workspace-trend-desc"><title id="workspace-trend-title">Workspace historical trends</title><desc id="workspace-trend-desc">Historical owner-scoped snapshots showing total tasks, open tasks and activity events over seven days.</desc>'+grid+lines+'<text x="44" y="174" class="chart-axis-label">'+escapeHtml(formatDate(first))+'</text><text x="524" y="174" text-anchor="end" class="chart-axis-label">'+escapeHtml(formatDate(last))+'</text></svg><div class="chart-legend chart-line-legend">'+legend+'</div>';
    }
  }
};
const renderProviderConnectionStackedChart = (analytics) => {
  const target = $("#analytics-provider-stacked-bar");
  if (!target) return;
  const grouped = new Map();
  for (const row of analytics?.connectionsByProvider || []) {
    const provider = String(row.provider_key || "unknown");
    const entry = grouped.get(provider) || { provider, connected: 0, other: 0 };
    const count = Math.max(0, Number(row.count || 0));
    if (row.status === "connected") entry.connected += count;
    else entry.other += count;
    grouped.set(provider, entry);
  }
  const rows = [...grouped.values()].filter((row) => row.connected + row.other > 0).sort((a, b) => a.provider.localeCompare(b.provider));
  if (!rows.length) {
    target.innerHTML = '<div class="integration-empty">No provider connection records are available for comparison.</div>';
    return;
  }
  const height = Math.max(112, rows.length * 48 + 18);
  const bars = rows.map((row, index) => {
    const y = 12 + index * 48;
    const total = row.connected + row.other;
    const connectedWidth = row.connected / total * 280;
    const otherWidth = Math.max(0, 280 - connectedWidth);
    return '<text x="0" y="'+(y+14)+'" class="chart-label">'+escapeHtml(row.provider)+'</text>' +
      '<rect x="145" y="'+y+'" width="280" height="18" rx="4" class="chart-track"></rect>' +
      '<rect x="145" y="'+y+'" width="'+connectedWidth.toFixed(2)+'" height="18" rx="4" fill="'+analyticsChartPalette[0]+'"></rect>' +
      '<rect x="'+(145+connectedWidth).toFixed(2)+'" y="'+y+'" width="'+otherWidth.toFixed(2)+'" height="18" rx="4" fill="'+analyticsChartPalette[2]+'"></rect>' +
      '<text x="438" y="'+(y+14)+'" class="chart-value">'+escapeHtml(row.connected)+'/'+escapeHtml(total)+'</text>';
  }).join("");
  const legend = '<div class="chart-legend-item"><span style="--legend-color:'+analyticsChartPalette[0]+'"></span><span>Connected</span></div><div class="chart-legend-item"><span style="--legend-color:'+analyticsChartPalette[2]+'"></span><span>Other states</span></div>';
  target.innerHTML = '<svg class="analytics-svg analytics-stacked-svg" viewBox="0 0 480 '+height+'" role="img" aria-labelledby="provider-mix-title provider-mix-desc"><title id="provider-mix-title">Provider connection mix</title><desc id="provider-mix-desc">Each provider bar represents 100 percent of its registered accounts, split between connected and other connection states.</desc>'+bars+'</svg><div class="chart-legend analytics-grouped-legend">'+legend+'</div>';
};
const renderProjectAnalyticsChart = (projects) => {
  const target = $("#analytics-project-grouped-bar");
  if (!target) return;
  const rows = (projects || []).map((project) => ({
    name: String(project.project_name || "Unnamed project"),
    open: Math.max(0, Number(project.open_tasks || 0)),
    completed: Math.max(0, Number(project.completed_tasks || 0)),
    cancelled: Math.max(0, Number(project.cancelled_tasks || 0)),
    total: Math.max(0, Number(project.total_tasks || 0))
  })).sort((a, b) => b.total - a.total).slice(0, 6);
  if (!rows.length) {
    target.innerHTML = '<div class="integration-empty">No project task records are available for comparison.</div>';
    return;
  }
  const series = [
    { key: "open", label: "Open", color: analyticsChartPalette[0] },
    { key: "completed", label: "Completed", color: analyticsChartPalette[1] },
    { key: "cancelled", label: "Cancelled", color: analyticsChartPalette[3] }
  ];
  const max = Math.max(1, ...rows.flatMap((row) => series.map((item) => row[item.key])));
  const height = Math.max(112, rows.length * 54 + 14);
  const bars = rows.map((row, index) => {
    const y = 12 + index * 54;
    const label = '<text x="0" y="'+(y+13)+'" class="chart-label">'+escapeHtml(row.name)+'</text>';
    const grouped = series.map((item, seriesIndex) => {
      const value = row[item.key];
      const barY = y + 18 + seriesIndex * 10;
      const width = value / max * 250;
      return '<rect x="166" y="'+barY+'" width="250" height="7" rx="3" class="chart-track"></rect>' +
        '<rect x="166" y="'+barY+'" width="'+width.toFixed(2)+'" height="7" rx="3" fill="'+item.color+'"></rect>' +
        '<text x="430" y="'+(barY+7)+'" class="chart-value">'+escapeHtml(value)+'</text>';
    }).join("");
    return label + grouped;
  }).join("");
  const legend = series.map((item) => '<div class="chart-legend-item"><span style="--legend-color:'+item.color+'"></span><span>'+item.label+'</span></div>').join("");
  target.innerHTML = '<svg class="analytics-svg analytics-grouped-svg" viewBox="0 0 470 '+height+'" role="img" aria-labelledby="project-workload-title project-workload-desc"><title id="project-workload-title">Project workload mix</title><desc id="project-workload-desc">The six projects with the largest task totals, compared by open, completed and cancelled tasks.</desc>'+bars+'</svg><div class="chart-legend analytics-grouped-legend">'+legend+'</div>';
};
const renderAnalyticsSnapshots = (snapshots) => {
  const items = snapshots || [];
  $("#analytics-history").innerHTML = items.length ? items.map((item,index) => {
    const totals = item.metrics.totals;
    const previous = items[index+1]?.metrics?.totals;
    const metrics = [["TASKS",totals.tasks],["OPEN",totals.openTasks],["OVERDUE",totals.overdueTasks],["ACTIVITY · 7D",totals.activityEvents7d]];
    return '<article class="analytics-snapshot"><div class="analytics-snapshot-head"><strong>'+escapeHtml(new Date(item.captured_at+"Z").toLocaleString())+'</strong><span>IMMUTABLE SNAPSHOT</span></div><div class="analytics-snapshot-metrics">'+metrics.map(([label,value]) => {
      const delta = previous ? Number(value)-Number(previous[label==="TASKS"?"tasks":label==="OPEN"?"openTasks":label==="OVERDUE"?"overdueTasks":"activityEvents7d"]) : null;
      return '<div><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong>'+(delta===null?'':'<small>'+escapeHtml(delta>0?"+": "")+escapeHtml(delta)+' vs previous</small>')+'</div>';
    }).join("")+'</div></article>';
  }).join("") : '<div class="integration-empty">No historical snapshots yet. Capture the first snapshot to start tracking trends.</div>';
};
const loadAnalytics = async () => {
  loadRiskIndicators();
  loadBenchmarks();
  loadResourceUtilization();
  loadCustomReports();
  const notice = $("#analytics-notice");
  try {
    const [result, history, projectAnalytics, projectList] = await Promise.all([
      api("/api/analytics/overview"),
      api("/api/analytics/snapshots"),
      api("/api/analytics/projects"),
      api("/api/projects")
    ]);
    const impactSelect = $("#impact-project-select");
    const availableProjects = projectList.projects || [];
    impactSelect.innerHTML = '<option value="">Choose a project</option>' + availableProjects.map((project) => '<option value="'+escapeHtml(project.id)+'">'+escapeHtml(project.name)+'</option>').join("");
    $("#impact-project-run").disabled = availableProjects.length === 0;
    state.analytics = result.analytics;
    state.analyticsSnapshots = history.snapshots || [];
    renderAnalyticsSnapshots(state.analyticsSnapshots);
    renderAnalyticsCharts(state.analytics, state.analyticsSnapshots);
    const projects = projectAnalytics.projects || [];
    renderProjectAnalyticsChart(projects);
    renderProviderConnectionStackedChart(state.analytics);
    $("#project-analytics").innerHTML = projects.length ? projects.map((project) => {
      const rate = project.completion_rate === null ? "No eligible tasks" : Number(project.completion_rate).toFixed(1) + "% complete";
      return '<article class="project-analytics-row"><div class="project-analytics-heading"><strong>'+escapeHtml(project.project_name)+'</strong><span class="integration-state state-'+escapeHtml(project.project_status)+'">'+escapeHtml(project.project_status.toUpperCase())+'</span></div><div class="project-analytics-metrics"><span>'+escapeHtml(project.total_tasks)+' tasks</span><span>'+escapeHtml(project.open_tasks)+' open</span><span>'+escapeHtml(project.blocked_tasks)+' blocked</span><span>'+escapeHtml(project.overdue_tasks)+' overdue</span><span>'+escapeHtml(project.completed_tasks)+' completed</span><span>'+escapeHtml(project.cancelled_tasks)+' cancelled</span></div><div class="project-analytics-foot"><strong>'+escapeHtml(rate)+'</strong><small>Last task activity: '+escapeHtml(project.last_task_activity || "No task activity")+'</small></div></article>';
    }).join("") : '<div class="integration-empty">No projects are available for analytics.</div>';
    const totals = state.analytics.totals;
    $("#analytics-summary").innerHTML = [
      ["TASKS", totals.tasks], ["OPEN TASKS", totals.openTasks],
      ["OVERDUE", totals.overdueTasks], ["ACTIVITY · 7 DAYS", totals.activityEvents7d]
    ].map(([label,value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    const extra = [
      ["AGENTS", totals.agents], ["KNOWLEDGE DOCUMENTS", totals.knowledgeDocuments],
      ["ORCHESTRATION PLANS", totals.orchestrationPlans], ["TASK RUNS", totals.taskRuns],
      ["PROVIDER CONNECTIONS", totals.providerConnections], ["DISCOVERED RESOURCES", totals.discoveredResources]
    ];
    $("#analytics-breakdowns").innerHTML = '<section class="analytics-group analytics-totals"><h3>Workspace totals</h3><div class="analytics-total-grid">'+extra.map(([label,value])=>'<div><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("")+'</div></section>' +
      analyticsGroups.map(([title,key,label]) => {
        const rows = state.analytics[key] || [];
        const max = Math.max(1, ...rows.map((row)=>Number(row.count||0)));
        return '<section class="analytics-group"><h3>'+escapeHtml(title)+'</h3>'+(rows.length?rows.map((row)=>{
          const value=Number(row.count||0);
          const name=label==="provider_key" ? row.provider_key+(row.status?" · "+row.status:row.resource_type?" · "+row.resource_type:"") : row[label];
          return '<div class="analytics-row"><div><span>'+escapeHtml(String(name||"Unknown").replaceAll("_"," "))+'</span><strong>'+escapeHtml(value)+'</strong></div><div class="analytics-meter"><span style="width:'+Math.max(0,Math.min(100,value/max*100))+'%"></span></div></div>';
        }).join(""):'<div class="integration-empty">No records yet.</div>')+'</section>';
      }).join("");
    $("#analytics-generated").textContent = "Updated " + new Date(state.analytics.generatedAt).toLocaleString();
    filterAnalytics();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Required domain migrations must be applied before Analytics can aggregate every module.";
    for (const selector of ["#analytics-status-bar", "#analytics-status-donut", "#analytics-history-line", "#analytics-project-grouped-bar", "#analytics-provider-stacked-bar"]) {
      const target = $(selector);
      if (target) target.innerHTML = '<div class="chart-empty"><strong>Chart data unavailable.</strong><span>'+escapeHtml(error.message)+'</span><span>Use Refresh to retry after the Analytics service is available.</span></div>';
    }
  }
};
const renderProjectImpact = (impact) => {
  const rows = impact.impacted_projects || [];
  $("#impact-project-results").innerHTML = '<div class="integration-summary">'+[
    ["DIRECT DEPENDENTS", impact.direct_dependents],
    ["TRANSITIVE DEPENDENTS", impact.transitive_dependents],
    ["TOTAL IMPACTED", impact.total_impacted_projects]
  ].map(([label,value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("")+'</div>' +
  (rows.length ? rows.map((item) => '<article class="project-impact-row"><div><strong>'+escapeHtml(item.name)+'</strong><small>'+escapeHtml(item.kind)+' · '+escapeHtml(item.status)+' · '+(item.dependency_depth===1?'Direct dependent':'Depth '+escapeHtml(item.dependency_depth))+'</small></div><span class="integration-state state-'+(item.impact_type==="direct"?'attention':'catalog')+'">'+escapeHtml(item.impact_type.toUpperCase())+'</span></article>').join("") : '<div class="integration-empty">No other workspace currently depends on this project.</div>');
};
const runProjectImpactAnalysis = async () => {
  const projectId = $("#impact-project-select").value;
  const notice = $("#impact-project-notice");
  if (!projectId) { notice.textContent = "Choose a workspace before running impact analysis."; return; }
  const button = $("#impact-project-run");
  button.disabled = true;
  notice.textContent = "Analyzing owner-scoped dependency relationships…";
  $("#impact-project-results").innerHTML = "";
  try {
    const result = await api("/api/projects/"+encodeURIComponent(projectId)+"/impact");
    renderProjectImpact(result.impact);
    notice.textContent = "Read-only analysis completed at "+new Date(result.impact.generated_at).toLocaleString()+". No workspace records were changed.";
  } catch (error) {
    notice.textContent = "Impact analysis unavailable: "+error.message;
  } finally { button.disabled = false; }
};
$("#impact-project-run").addEventListener("click", runProjectImpactAnalysis);
$("#impact-project-select").addEventListener("change", () => {
  $("#impact-project-run").disabled = !$("#impact-project-select").value;
  $("#impact-project-results").innerHTML = "";
  $("#impact-project-notice").textContent = "Run analysis to inspect direct and transitive dependents.";
});
const filterAnalytics = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#analytics-breakdowns").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  for (const item of $("#project-analytics").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const ORCHESTRATION_NEXT_STATUSES = {
  draft: ["draft", "ready", "cancelled"],
  ready: ["ready", "completed", "cancelled"],
  completed: ["completed"],
  cancelled: ["cancelled"]
};
const renderOrchestrationSimulation = (simulation) => {
  const panel = $("#orchestration-simulation-panel");
  const target = $("#orchestration-simulation");
  if (!panel || !target) return;
  panel.hidden = false;
  const summary = [
    ["ORDERED", simulation.ordered_count],
    ["WAITING", simulation.waiting_count],
    ["BLOCKED", simulation.blocked_count],
    ["COMPLETED", simulation.completed_count]
  ];
  const summaryHtml = '<div class="integration-summary">'+summary.map(([label,value]) =>
    '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>'
  ).join("")+'</div>';
  const readiness = '<div class="workforce-boundary"><strong>'+ (simulation.can_mark_ready ? "Readiness checks pass" : "Readiness blocked") +'</strong><span>'+
    (simulation.can_mark_ready ? "The plan satisfies current readiness checks. This preview does not change its status." : "Resolve the listed blockers before the plan can be marked ready.")+
    (simulation.can_complete ? " All plan tasks are already completed." : "")+'</span></div>';
  const issues = simulation.issues.length
    ? '<ul class="orchestration-simulation-issues">'+simulation.issues.map((issue) =>
        '<li><strong>'+escapeHtml(issue.code.replaceAll("_"," "))+'</strong><span>'+escapeHtml(issue.message)+'</span></li>'
      ).join("")+'</ul>'
    : '<p class="field-help">No readiness blockers were detected.</p>';
  const steps = simulation.steps.length
    ? '<ol class="orchestration-steps">'+simulation.steps.map((step) =>
        '<li><span class="orchestration-position">'+(Number(step.position)+1)+'</span><div><strong>'+escapeHtml(step.task_title)+'</strong><small>'+escapeHtml(step.task_status.replaceAll("_"," "))+' · '+escapeHtml(step.state)+'</small>'+
        (step.waiting_for.length ? '<small>Waiting for: '+escapeHtml(step.waiting_for.join(", "))+'</small>' : '')+
        (step.blockers.length ? '<small>'+escapeHtml(step.blockers.join(" "))+'</small>' : '')+'</div></li>'
      ).join("")+'</ol>'
    : '<div class="integration-empty">This plan has no tasks to simulate.</div>';
  target.innerHTML = '<p class="field-help">Plan: '+escapeHtml(simulation.plan_title)+' · Simulated '+escapeHtml(simulation.simulated_at)+'</p>'+summaryHtml+readiness+issues+steps;
};
const loadOrchestrator = async () => {
  const notice = $("#orchestrator-notice");
  try {
    const [plans, tasks] = await Promise.all([api("/api/orchestration-plans"), api("/api/tasks?limit=100")]);
    state.orchestrationPlans = plans.plans || [];
    state.tasks = tasks.tasks || [];
    const summary = [
      ["PLANS", state.orchestrationPlans.length],
      ["DRAFT", state.orchestrationPlans.filter((item) => item.status === "draft").length],
      ["READY", state.orchestrationPlans.filter((item) => item.status === "ready").length],
      ["COMPLETED", state.orchestrationPlans.filter((item) => item.status === "completed").length]
    ];
    $("#orchestration-summary").innerHTML = summary.map(([label,value]) =>
      '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>'
    ).join("");
    $("#orchestration-plans").innerHTML = state.orchestrationPlans.length ? state.orchestrationPlans.map((plan) => {
      const options = (ORCHESTRATION_NEXT_STATUSES[plan.status] || [plan.status]).map((value) =>
        '<option value="'+value+'" '+(value===plan.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>'
      ).join("");
      const steps = (plan.steps || []).map((step) =>
        '<li><span class="orchestration-position">'+(Number(step.position)+1)+'</span><div><strong>'+escapeHtml(step.task_title)+'</strong><small>'+escapeHtml(step.task_status.replaceAll("_"," "))+'</small></div></li>'
      ).join("");
      return '<article class="orchestration-card"><div class="agent-card-top"><span class="agent-type">'+(plan.step_count || 0)+' TASKS</span><span class="integration-state state-'+escapeHtml(plan.status)+'">'+escapeHtml(plan.status.toUpperCase())+'</span></div><h3>'+escapeHtml(plan.title)+'</h3>'+(plan.description?'<p>'+escapeHtml(plan.description)+'</p>':'')+'<ol class="orchestration-steps">'+steps+'</ol><div class="orchestration-actions"><button type="button" class="secondary-button" data-simulate-orchestration="'+escapeHtml(plan.id)+'">Simulate</button><label><span>PLAN STATUS</span><select data-orchestration-status="'+escapeHtml(plan.id)+'">'+options+'</select></label></div></article>';
    }).join("") : '<div class="integration-empty">No orchestration plans yet. Create a plan from existing Task Engine records.</div>';
    filterOrchestrator();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Confirm that the approved orchestration schema migration is applied before using this view.";
  }
};
const filterOrchestrator = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#orchestration-plans").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const renderOrchestrationTaskPicker = () => {
  const selected = new Set(state.orchestrationTaskOrder);
  $("#orchestration-task-picker").innerHTML = state.tasks.filter((task) => task.status !== "cancelled").map((task) =>
    '<label class="orchestration-task-choice"><input type="checkbox" data-orchestration-task="'+escapeHtml(task.id)+'" '+(selected.has(task.id)?"checked":"")+'><span><strong>'+escapeHtml(task.title)+'</strong><small>'+escapeHtml(task.status.replaceAll("_"," "))+'</small></span></label>'
  ).join("") || '<p class="field-help">No eligible tasks are available.</p>';
  const byId = new Map(state.tasks.map((task) => [task.id, task]));
  $("#orchestration-selected-tasks").innerHTML = state.orchestrationTaskOrder.map((id,index) => {
    const task = byId.get(id);
    if (!task) return "";
    return '<li><span class="orchestration-position">'+(index+1)+'</span><strong>'+escapeHtml(task.title)+'</strong><button type="button" class="mini-button" data-move-orchestration-task="'+escapeHtml(id)+'" data-direction="-1" '+(index===0?"disabled":"")+' aria-label="Move '+escapeHtml(task.title)+' up">↑</button><button type="button" class="mini-button" data-move-orchestration-task="'+escapeHtml(id)+'" data-direction="1" '+(index===state.orchestrationTaskOrder.length-1?"disabled":"")+' aria-label="Move '+escapeHtml(task.title)+' down">↓</button><button type="button" class="mini-button" data-remove-orchestration-task="'+escapeHtml(id)+'" aria-label="Remove '+escapeHtml(task.title)+'">×</button></li>';
  }).join("");
};
const loadCentralAgent = async () => {
  loadExecutionBudgets();
  const notice = $("#central-agent-notice");
  try {
    const result = await api("/api/central-agent/overview");
    state.centralAgent = result;
    const overview = result.overview || {};
    const context = overview.context || {};
    const tasks = context.open_tasks || [];
    const agents = context.agents || [];
    const knowledge = context.published_knowledge || [];
    const plans = context.orchestration_plans || [];
    $("#central-agent-summary").innerHTML = [
      ["OPEN TASKS", tasks.length],
      ["AVAILABLE AGENTS", agents.filter((item) => item.status === "available").length],
      ["PUBLISHED KNOWLEDGE", knowledge.length],
      ["ACTIVE PLANS", plans.length]
    ].map(([label, value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#central-agent-context").innerHTML =
      '<div class="central-agent-context-grid">'+
      '<article><strong>Open tasks</strong><ul>'+(tasks.length ? tasks.slice(0,8).map((item)=>'<li>'+escapeHtml(item.title)+' <small>'+escapeHtml(item.status)+' · '+escapeHtml(item.priority)+'</small></li>').join("") : '<li class="empty-context">No open tasks.</li>')+'</ul></article>'+
      '<article><strong>AI Workforce</strong><ul>'+(agents.length ? agents.slice(0,8).map((item)=>'<li>'+escapeHtml(item.display_name)+' <small>'+escapeHtml(item.role)+' · '+escapeHtml(item.status)+'</small></li>').join("") : '<li class="empty-context">No agent profiles.</li>')+'</ul></article>'+
      '<article><strong>Published Knowledge</strong><ul>'+(knowledge.length ? knowledge.slice(0,8).map((item)=>'<li>'+escapeHtml(item.title)+' <small>Version '+escapeHtml(item.current_version)+'</small></li>').join("") : '<li class="empty-context">No published documents.</li>')+'</ul></article>'+
      '<article><strong>Orchestration plans</strong><ul>'+(plans.length ? plans.slice(0,8).map((item)=>'<li>'+escapeHtml(item.title)+' <small>'+escapeHtml(item.status)+'</small></li>').join("") : '<li class="empty-context">No active plans.</li>')+'</ul></article>'+
      '</div>';
    const intakes = result.intakes || [];
    $("#central-agent-intakes").innerHTML = intakes.length ? intakes.map((item)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(item.task_title || "Task intake")+'</strong><small>'+escapeHtml(item.request_text)+' · '+escapeHtml(item.created_at)+'</small><small>Task: '+escapeHtml(item.task_status || "Unavailable")+' · '+escapeHtml(item.task_priority || "—")+'</small></div><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></article>'
    ).join("") : '<div class="integration-empty">No task intakes have been submitted.</div>';
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0016 is available before using Central Agent.";
  }
};
const loadAIOffices = async () => {
  const notice = $("#ai-offices-notice");
  try {
    const [officeResult, agentResult, taskResult, knowledgeResult, planResult] = await Promise.allSettled([
      api("/api/ai-offices"), api("/api/agents"), api("/api/tasks?limit=100"),
      api("/api/knowledge?limit=100"), api("/api/orchestration-plans")
    ]);
    if (officeResult.status !== "fulfilled") throw officeResult.reason;
    state.aiOffices = officeResult.value.offices || [];
    state.aiOfficeHandoffs = officeResult.value.handoffs || [];
    state.aiOfficeAgents = agentResult.status === "fulfilled" ? agentResult.value.agents || [] : [];
    state.aiOfficeTasks = taskResult.status === "fulfilled" ? taskResult.value.tasks || [] : [];
    state.aiOfficeKnowledge = knowledgeResult.status === "fulfilled" ? knowledgeResult.value.documents || [] : [];
    state.aiOfficePlans = planResult.status === "fulfilled" ? planResult.value.plans || [] : [];
    const officeData = await mapWithConcurrency(state.aiOffices, 4, async (office) => {
      const [members, resources, events] = await Promise.allSettled([
        api("/api/ai-offices/" + encodeURIComponent(office.id) + "/members"),
        api("/api/ai-offices/" + encodeURIComponent(office.id) + "/resources"),
        api("/api/ai-offices/" + encodeURIComponent(office.id) + "/events")
      ]);
      return [office.id, {
        members: members.status === "fulfilled" ? members.value.members || [] : [],
        resources: resources.status === "fulfilled" ? resources.value.resources || [] : [],
        events: events.status === "fulfilled" ? events.value.events || [] : [],
        partial: [members,resources,events].some((result) => result.status === "rejected")
      }];
    });
    state.aiOfficeData = Object.fromEntries(officeData.filter((item) => Array.isArray(item)));
    const officeDataIssues = officeData.filter((item) => !Array.isArray(item) || item[1].partial).length;
    const supportingIssues = [agentResult,taskResult,knowledgeResult,planResult].filter((result) => result.status === "rejected").length;

    const activeMembers = Object.values(state.aiOfficeData).reduce((sum, item) => sum + item.members.filter((member) => member.status === "active").length, 0);
    const resourceCount = Object.values(state.aiOfficeData).reduce((sum, item) => sum + item.resources.length, 0);
    const openHandoffs = state.aiOfficeHandoffs.filter((item) => ["proposed", "accepted"].includes(item.status)).length;
    $("#ai-offices-summary").innerHTML = [
      ["OFFICES", state.aiOffices.length], ["ACTIVE MEMBERS", activeMembers],
      ["LINKED RESOURCES", resourceCount], ["OPEN HANDOFFS", openHandoffs]
    ].map(([label, value]) => '<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    const taskOptions = state.aiOfficeTasks.filter((item) => !["completed", "cancelled"].includes(item.status))
      .map((item) => '<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.title)+' · '+escapeHtml(item.status)+'</option>').join("");
    const officeOptions = state.aiOffices.filter((item) => item.status === "active")
      .map((item) => '<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.name)+'</option>').join("");
    $("#ai-office-handoff-form").elements.source_office_id.innerHTML = '<option value="">Choose source</option>'+officeOptions;
    $("#ai-office-handoff-form").elements.target_office_id.innerHTML = '<option value="">Choose target</option>'+officeOptions;
    $("#ai-office-handoff-form").elements.task_id.innerHTML = '<option value="">Choose task</option>'+taskOptions;
    $("#ai-offices-list").innerHTML = state.aiOffices.length ? state.aiOffices.map((office) => {
      const data = state.aiOfficeData[office.id] || { members: [], resources: [], events: [] };
      const memberOptions = state.aiOfficeAgents.filter((agent) => agent.status !== "archived" && !data.members.some((member) => member.agent_id === agent.id && member.status !== "removed"))
        .map((agent) => '<option value="'+escapeHtml(agent.id)+'">'+escapeHtml(agent.display_name)+' · '+escapeHtml(agent.role)+'</option>').join("");
      const resourceOptions = [
        ...state.aiOfficeTasks.map((item) => ({ id:item.id, label:"Task · "+item.title })),
        ...state.aiOfficeKnowledge.map((item) => ({ id:item.id, label:"Knowledge · "+item.title })),
        ...state.aiOfficePlans.map((item) => ({ id:item.id, label:"Plan · "+item.title }))
      ].map((item) => '<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.label)+'</option>').join("");
      const members = data.members.length ? data.members.map((member) =>
        '<div class="ai-office-member"><div><strong>'+escapeHtml(member.agent_name)+'</strong><small>'+escapeHtml(member.agent_role)+' · '+escapeHtml(member.membership_role)+'</small></div><span class="integration-state state-'+escapeHtml(member.status)+'">'+escapeHtml(member.status.toUpperCase())+'</span>'+(member.status === "invited" ? '<button class="mini-button" type="button" data-office-member-status="active" data-membership-id="'+escapeHtml(member.id)+'">Activate</button>' : member.status === "active" ? '<button class="mini-button" type="button" data-office-member-status="removed" data-membership-id="'+escapeHtml(member.id)+'">Remove</button>' : '<button class="mini-button" type="button" data-office-member-status="invited" data-membership-id="'+escapeHtml(member.id)+'">Re-invite</button>')+'</div>'
      ).join("") : '<div class="integration-empty">No office members yet.</div>';
      const resources = data.resources.length ? data.resources.map((item) => '<div class="ai-office-resource"><strong>'+escapeHtml(item.resource_type.replaceAll("_"," "))+'</strong><small>'+escapeHtml(item.resource_id)+'</small></div>').join("") : '<div class="integration-empty">No shared resources linked.</div>';
      const eventRows = data.events.slice(0,6).map((item) => '<div class="ai-office-event"><strong>'+escapeHtml(item.event_type)+'</strong><small>'+escapeHtml(item.created_at)+'</small></div>').join("");
      const statusOptions = ["active","paused","archived"].map((value)=>'<option value="'+value+'" '+(office.status===value?"selected":"")+'>'+value.toUpperCase()+'</option>').join("");
      return '<article class="ai-office-card" data-ai-office-card="'+escapeHtml(office.id)+'"><div class="ai-office-card-heading"><div><span class="agent-type">'+escapeHtml(office.slug)+'</span><h3>'+escapeHtml(office.name)+'</h3><p>'+escapeHtml(office.description || "No description provided.")+'</p></div><span class="integration-state state-'+escapeHtml(office.status)+'">'+escapeHtml(office.status.toUpperCase())+'</span></div>'+(data.partial?'<p class="command-data-note">Some office details are unavailable. Refresh to retry these records.</p>':'')+'<p class="ai-office-responsibilities">'+escapeHtml(office.responsibilities || "Responsibilities not defined.")+'</p><div class="ai-office-metrics"><span>'+escapeHtml(office.active_member_count)+' active members</span><span>'+escapeHtml(office.resource_count)+' linked resources</span><span>'+escapeHtml(office.open_handoff_count)+' open handoffs</span></div><label class="ai-office-status"><span>OFFICE STATUS</span><select data-ai-office-status="'+escapeHtml(office.id)+'">'+statusOptions+'</select></label><details class="ai-office-details"><summary>Members ('+data.members.length+')</summary><div class="ai-office-detail-content">'+members+'<form class="ai-office-inline-form" data-office-member-form="'+escapeHtml(office.id)+'"><select name="agent_id" required><option value="">Invite an agent</option>'+memberOptions+'</select><select name="membership_role"><option value="member">Member</option><option value="lead">Lead</option><option value="specialist">Specialist</option></select><button class="mini-button" type="submit" '+(!memberOptions?"disabled":"")+'>Invite</button></form></div></details><details class="ai-office-details"><summary>Shared resources ('+data.resources.length+')</summary><div class="ai-office-detail-content">'+resources+'<form class="ai-office-inline-form" data-office-resource-form="'+escapeHtml(office.id)+'"><select name="resource_type"><option value="task">Task</option><option value="knowledge">Knowledge</option><option value="orchestration_plan">Orchestration plan</option></select><select name="resource_id" required><option value="">Choose canonical record</option>'+resourceOptions+'</select><button class="mini-button" type="submit">Link</button></form></div></details><details class="ai-office-details"><summary>Recent office activity</summary><div class="ai-office-detail-content">'+(eventRows || '<div class="integration-empty">No office events yet.</div>')+'</div></details></article>';
    }).join("") : '<div class="integration-empty">No AI Offices created yet. Define an office to establish a responsibility boundary.</div>';
    $("#ai-office-handoffs").innerHTML = state.aiOfficeHandoffs.length ? state.aiOfficeHandoffs.map((item) => {
      const options = ["proposed","accepted","declined","cancelled","completed"].map((value)=>'<option value="'+value+'" '+(item.status===value?"selected":"")+'>'+value.toUpperCase()+'</option>').join("");
      return '<article class="integration-row"><div><strong>'+escapeHtml(item.source_office_name)+' → '+escapeHtml(item.target_office_name)+'</strong><small>'+escapeHtml(item.task_title)+' · '+escapeHtml(item.notes || "No handoff notes")+'</small></div><label class="assignment-status-label"><span>HANDOFF</span><select data-office-handoff-status="'+escapeHtml(item.id)+'">'+options+'</select></label><button class="mini-button" type="button" data-save-office-handoff="'+escapeHtml(item.id)+'">Update</button></article>';
    }).join("") : '<div class="integration-empty">No cross-office handoffs have been proposed.</div>';
    filterAIOffices();
    notice.textContent = officeDataIssues || supportingIssues ? "Some supporting office data could not be loaded ("+officeDataIssues+" office detail set(s), "+supportingIssues+" shared source(s)). Available records remain visible; refresh to retry." : "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0017 is available before using AI Offices.";
  }
};
const filterAIOffices = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#ai-offices-list").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  for (const item of $("#ai-office-handoffs").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const loadMessenger = async () => {
  const notice = $("#messenger-notice");
  try {
    const [conversations, agents, tasks, offices, plans] = await Promise.all([
      api("/api/conversations"), api("/api/agents"), api("/api/tasks?limit=100"),
      api("/api/ai-offices"), api("/api/orchestration-plans")
    ]);
    state.conversations = conversations.conversations || [];
    state.messengerAgents = agents.agents || [];
    state.messengerTasks = tasks.tasks || [];
    state.messengerOffices = offices.offices || [];
    state.messengerPlans = plans.plans || [];
    $("#messenger-count").textContent = state.conversations.length + " conversations";
    $("#conversation-list").innerHTML = state.conversations.length ? state.conversations.map((item) =>
      '<button class="conversation-item '+(item.id===state.selectedConversationId?"selected":"")+'" type="button" data-open-conversation="'+escapeHtml(item.id)+'"><span class="conversation-item-top"><strong>'+escapeHtml(item.title)+'</strong><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span></span><small>'+(item.last_message?escapeHtml(item.last_message):"No messages yet")+'</small><span class="conversation-item-meta">'+escapeHtml(item.participant_count)+' participants · '+escapeHtml(item.last_message_at || item.created_at)+(Number(item.unread_count)>0?' · '+escapeHtml(item.unread_count)+' unread':'')+'</span></button>'
    ).join("") : '<div class="integration-empty">No conversations yet. Create one to start an internal discussion.</div>';
    $("#messenger-create-form").elements.agent_ids.innerHTML = state.messengerAgents.filter((agent)=>agent.status!=="archived")
      .map((agent)=>'<option value="'+escapeHtml(agent.id)+'">'+escapeHtml(agent.display_name)+' · '+escapeHtml(agent.role)+'</option>').join("");
    populateMessengerContextOptions();
    if (state.selectedConversationId && state.conversations.some((item)=>item.id===state.selectedConversationId)) {
      await openMessengerConversation(state.selectedConversationId);
    } else {
      state.selectedConversationId = null;
      state.activeConversation = null;
      $("#messenger-empty").hidden = false;
      $("#messenger-thread-content").hidden = true;
    }
    filterMessenger();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0018 is available before using Messenger.";
  }
};
const populateMessengerContextOptions = () => {
  const form = $("#messenger-create-form");
  const type = form.elements.context_type.value;
  const options = type === "task" ? state.messengerTasks.map((item)=>({id:item.id,label:item.title}))
    : type === "ai_office" ? state.messengerOffices.map((item)=>({id:item.id,label:item.name}))
    : type === "orchestration_plan" ? state.messengerPlans.map((item)=>({id:item.id,label:item.title})) : [];
  form.elements.context_id.innerHTML = '<option value="">Choose a context record</option>'+options.map((item)=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.label)+'</option>').join("");
  form.elements.context_id.disabled = !type;
};
const openMessengerConversation = async (conversationId) => {
  const conversation = state.conversations.find((item)=>item.id===conversationId);
  if (!conversation) return;
  state.selectedConversationId = conversationId;
  state.activeConversation = conversation;
  const result = await api("/api/conversations/"+encodeURIComponent(conversationId)+"/messages");
  $("#messenger-empty").hidden = true;
  $("#messenger-thread-content").hidden = false;
  $("#messenger-thread-title").textContent = conversation.title;
  const context = conversation.context_type ? conversation.context_type.replaceAll("_"," ")+" · "+conversation.context_id : "Internal workspace conversation";
  $("#messenger-thread-context").textContent = context+" · "+conversation.status;
  $("#messenger-archive").textContent = conversation.status === "archived" ? "Reopen" : "Archive";
  $("#messenger-message-body").disabled = conversation.status !== "active";
  $("#messenger-message-form").querySelector("button").disabled = conversation.status !== "active";
  const messages = result.messages || [];
  $("#messenger-messages").innerHTML = messages.length ? messages.map((item)=>
    '<article class="messenger-message '+(item.sender_type==="owner"?"own-message":"agent-message")+'"><div class="messenger-message-meta"><strong>'+escapeHtml(item.sender_name)+'</strong><small>'+escapeHtml(item.created_at)+'</small></div><p>'+escapeHtml(item.body)+'</p></article>'
  ).join("") : '<div class="integration-empty">No messages yet. Send the first update.</div>';
  $("#messenger-messages").scrollTop = $("#messenger-messages").scrollHeight;
  await api("/api/conversations/"+encodeURIComponent(conversationId)+"/read",{method:"POST",body:"{}"});
  const index = state.conversations.findIndex((item)=>item.id===conversationId);
  if (index >= 0) state.conversations[index].unread_count = 0;
  $("#conversation-list").querySelectorAll("[data-open-conversation]").forEach((button)=>button.classList.toggle("selected",button.dataset.openConversation===conversationId));
};
const filterMessenger = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#conversation-list").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const loadAutomation = async () => {
  loadRecoveryCases();
  const notice = $("#automation-notice");
  try {
    const result = await api("/api/automations");
    state.automationWorkflows = result.workflows || [];
    const workflowEntries = await mapWithConcurrency(state.automationWorkflows, 4, async (workflow) => {
      const [runs, versions, events] = await Promise.allSettled([
        api("/api/automations/" + encodeURIComponent(workflow.id) + "/runs"),
        api("/api/automations/" + encodeURIComponent(workflow.id) + "/versions"),
        api("/api/automations/" + encodeURIComponent(workflow.id) + "/events")
      ]);
      return [workflow.id, {
        runs: runs.status === "fulfilled" ? runs.value.runs || [] : [],
        versions: versions.status === "fulfilled" ? versions.value.versions || [] : [],
        events: events.status === "fulfilled" ? events.value.events || [] : [],
        partial: runs.status === "rejected" || versions.status === "rejected" || events.status === "rejected"
      }];
    });
    const validWorkflowEntries = workflowEntries.filter((item) => Array.isArray(item));
    state.automationRuns = Object.fromEntries(validWorkflowEntries.map(([id, data]) => [id, data.runs]));
    state.automationVersions = Object.fromEntries(validWorkflowEntries.map(([id, data]) => [id, data.versions]));
    state.automationEvents = Object.fromEntries(validWorkflowEntries.map(([id, data]) => [id, data.events]));
    const workflowHistoryIssues = workflowEntries.filter((item) => !Array.isArray(item) || item[1].partial).length;
    state.automationHistoryPartial = Object.fromEntries(validWorkflowEntries.map(([id,data]) => [id, data.partial]));
    const runs = Object.values(state.automationRuns).flat();
    $("#automation-summary").innerHTML = [
      ["WORKFLOWS", state.automationWorkflows.length],
      ["READY", state.automationWorkflows.filter((item)=>item.status==="ready").length],
      ["DRY-RUN PLANS", runs.length],
      ["APPROVAL-BLOCKED", runs.filter((item)=>Number(item.requires_approval)===1).length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#automation-workflows").innerHTML = state.automationWorkflows.length ? state.automationWorkflows.map((workflow) => {
      let definition = { steps: [] };
      try { definition = JSON.parse(workflow.definition_json || "{}"); } catch { definition = { steps: [] }; }
      const steps = Array.isArray(definition.steps) ? definition.steps : [];
      const statusOptions = ["draft","ready","paused","archived"].map((value)=>'<option value="'+value+'" '+(workflow.status===value?"selected":"")+'>'+value.toUpperCase()+'</option>').join("");
      const workflowRuns = state.automationRuns[workflow.id] || [];
      const versions = state.automationVersions[workflow.id] || [];
      const events = state.automationEvents[workflow.id] || [];
      const eventRows = events.map((event)=>'<div class="automation-version-row"><strong>'+escapeHtml(event.event_type.replaceAll("."," · "))+'</strong><small>'+escapeHtml(event.created_at)+' · Actor '+escapeHtml(event.actor_id)+'</small>'+(event.run_id?'<small>Run '+escapeHtml(event.run_id)+'</small>':'')+'<small>'+escapeHtml(JSON.stringify(event.details || {}))+'</small></div>').join("");
      const versionRows = versions.map((version)=>'<div class="automation-version-row"><strong>Version '+escapeHtml(version.version_number)+'</strong><small>'+escapeHtml(version.definition_hash)+' · '+escapeHtml(version.created_at)+'</small></div>').join("");
      const runRows = workflowRuns.length ? workflowRuns.map((run)=>
        '<article class="automation-run"><div><strong>Dry-run plan · '+escapeHtml(run.status.toUpperCase())+'</strong><small>Version '+escapeHtml(run.version_number)+' · '+escapeHtml(run.step_count)+' steps · '+escapeHtml(run.created_at)+'</small><small>'+(Number(run.requires_approval)===1?"Approval required before any future execution.":"Read-only plan; no action executed.")+'</small></div><div class="automation-run-actions"><button class="mini-button" type="button" data-inspect-automation-run="'+escapeHtml(run.id)+'">Inspect</button>'+(run.status==="planned"?'<button class="mini-button" type="button" data-cancel-automation-run="'+escapeHtml(run.id)+'">Cancel</button>':'')+'</div><div class="automation-run-steps" data-automation-run-steps="'+escapeHtml(run.id)+'" hidden></div></article>'
      ).join("") : '<div class="integration-empty">No dry-run plans recorded.</div>';
      return '<article class="automation-workflow-card" data-automation-card="'+escapeHtml(workflow.id)+'"><div class="automation-workflow-heading"><div><span class="agent-type">VERSION '+escapeHtml(workflow.current_version)+'</span><h3>'+escapeHtml(workflow.name)+'</h3><p>'+escapeHtml(workflow.description || "No description provided.")+'</p></div><span class="integration-state state-'+escapeHtml(workflow.status)+'">'+escapeHtml(workflow.status.toUpperCase())+'</span></div>'+(state.automationHistoryPartial?.[workflow.id]?'<p class="command-data-note">Some run or version history is unavailable for this workflow.</p>':'')+'<div class="automation-step-list">'+steps.map((step,index)=>'<div class="automation-step"><span>'+(index+1)+'</span><div><strong>'+escapeHtml(step.action_type)+'</strong><small>'+escapeHtml(step.risk_level)+' · '+escapeHtml(step.timeout_ms)+' ms · '+escapeHtml(step.retry_limit)+' retries</small></div><span class="integration-state '+(step.risk_level==="read"?"state-connected":"state-blocked")+'">'+(step.risk_level==="read"?"PLAN":"BLOCKED")+'</span></div>').join("")+'</div><div class="automation-workflow-controls"><label><span>WORKFLOW STATUS</span><select data-automation-status="'+escapeHtml(workflow.id)+'">'+statusOptions+'</select></label><button class="mini-button" type="button" data-plan-automation="'+escapeHtml(workflow.id)+'" '+(workflow.status!=="ready"?"disabled":"") +'>Create dry-run plan</button></div><details class="automation-version-history"><summary>Version history ('+versions.length+')</summary><div class="automation-version-list">'+versionRows+'</div></details><details class="automation-version-editor"><summary>Create immutable next version</summary><form class="automation-version-form" data-automation-version-form="'+escapeHtml(workflow.id)+'"><textarea name="steps_json" rows="8" spellcheck="false">'+escapeHtml(JSON.stringify(steps,null,2))+'</textarea><button class="mini-button" type="submit" '+(!["draft","paused"].includes(workflow.status)?"disabled":"")+'>Save next version</button><small>Only draft or paused workflows can receive a new version.</small></form></details><form class="automation-trigger-form" data-automation-trigger-form="'+escapeHtml(workflow.id)+'"><select name="trigger_type"><option value="manual">Manual trigger</option><option value="schedule">Schedule trigger</option><option value="event">Event trigger</option></select><input name="config_json" maxlength="2000" value="{}" aria-label="Trigger configuration JSON"><button class="mini-button" type="submit">Add disabled trigger</button></form><small class="field-help">Schedule config (UTC): daily {"frequency":"daily","time_utc":"09:00"}; weekly adds "day_of_week":0–6; monthly adds "day_of_month":1–28. Triggers remain disabled.</small><button class="mini-button" type="button" data-analyze-automation-dependencies="'+escapeHtml(workflow.id)+'">Analyze step dependencies</button><button class="mini-button" type="button" data-check-automation-schedules="'+escapeHtml(workflow.id)+'">Check schedule conflicts</button><div class="automation-runs"><strong>Run history</strong>'+runRows+'</div><details class="automation-version-history"><summary>Audit history ('+events.length+')</summary><div class="automation-version-list">'+(eventRows || '<p class="field-help">No audit events recorded yet.</p>')+'</div></details></article>';
    }).join("") : '<div class="integration-empty">No automation workflows defined. Save a workflow to begin versioned planning.</div>';
    filterAutomation();
    notice.textContent = workflowHistoryIssues ? workflowHistoryIssues+" workflow history record set(s) could not be fully loaded. Other workflows remain available; refresh to retry." : "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0019 is available before using Automation.";
  }
};
const filterAutomation = () => {
  const query = state.query.trim().toLowerCase();
  for (const item of $("#automation-workflows").children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
};
const loadAIProviders = async () => {
  loadProviderUsage();
  loadProviderCosts();
  loadProviderRateLimits();
  loadProviderCredentialEvents();
  loadFailoverPolicies();
  loadModelEvaluations();
  const notice = $("#ai-providers-notice");
  try {
    const result = await api("/api/ai-providers");
    state.aiProviders = result;
    const connections = result.connections || [];
    const models = result.models || [];
    const routes = result.routingProfiles || [];
    $("#ai-providers-summary").innerHTML = [
      ["PROVIDERS", (result.catalog || []).length],
      ["CONNECTIONS", connections.length],
      ["MODEL PROFILES", models.length],
      ["ROUTING PROFILES", routes.length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#ai-provider-catalog").innerHTML = (result.catalog || []).map((provider)=>
      '<article class="ai-provider-catalog-card"><div><strong>'+escapeHtml(provider.name)+'</strong><small>'+escapeHtml(provider.protocol.replaceAll("_"," "))+'</small><p>'+escapeHtml(provider.description)+'</p></div><div class="ai-provider-capabilities">'+provider.capabilities.map((cap)=>'<span>'+escapeHtml(cap.replaceAll("_"," "))+'</span>').join("")+'</div><span class="integration-state state-blocked">CONFIGURATION ONLY</span></article>'
    ).join("");
    $("#ai-provider-connections").innerHTML = connections.length ? connections.map((connection)=>{
      const provider = (result.catalog || []).find((item)=>item.key===connection.provider_key);
      const credential = connection.provider_key === "cloudflare_workers_ai" ? '<div class="field-help">Uses a Worker binding; no API key is accepted.</div>' :
        '<form class="ai-provider-credential-form" data-ai-provider-credential="'+escapeHtml(connection.id)+'"><label>API credential<input name="credential" type="password" autocomplete="new-password" maxlength="16384" required placeholder="Enter credential to store encrypted"></label><button class="mini-button" type="submit">'+(connection.credential_ref?"Rotate encrypted credential":"Store encrypted credential")+'</button></form>';
      return '<article class="ai-provider-connection-card"><div class="ai-provider-card-heading"><div><strong>'+escapeHtml(connection.display_name)+'</strong><small>'+escapeHtml(provider?.name || connection.provider_key)+' · '+escapeHtml(connection.account_label || "No account label")+'</small></div><span class="integration-state state-'+escapeHtml(connection.status)+'">'+escapeHtml(connection.status.toUpperCase())+'</span></div><div class="ai-provider-card-meta"><span>Credential: '+(connection.credential_ref?"Encrypted and stored":"Not stored")+'</span><span>Execution: DISABLED</span></div>'+credential+(connection.credential_ref?'<button class="mini-button" type="button" data-revoke-ai-provider-credential="'+escapeHtml(connection.id)+'">Revoke credential</button>':'')+'</article>';
    }).join("") : '<div class="integration-empty">No AI provider connections configured.</div>';
    const connectionOptions = connections.map((item)=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.display_name)+' · '+escapeHtml(item.provider_key)+'</option>').join("");
    $("#ai-model-profile-form").elements.connection_id.innerHTML = '<option value="">Choose a connection</option>'+connectionOptions;
    const providerFilter = $("#ai-model-provider-filter");
    const selectedProvider = providerFilter.value;
    const modelProviders = [...new Map(models.map((item)=>[item.provider_key, item.provider_name || item.provider_key])).entries()].sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
    providerFilter.innerHTML = '<option value="">All configured providers</option>'+modelProviders.map(([key,name])=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(name)+'</option>').join("");
    providerFilter.value = modelProviders.some(([key])=>key===selectedProvider) ? selectedProvider : "";
    const modelOptions = models.map((item)=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.display_name)+' · '+escapeHtml(item.model_key)+'</option>').join("");
    $("#ai-routing-profile-form").elements.primary_model_profile_id.innerHTML = '<option value="">Choose primary model</option>'+modelOptions;
    $("#ai-routing-profile-form").elements.fallback_profile_ids.innerHTML = modelOptions;
    $("#ai-model-profiles").innerHTML = models.length ? models.map((model)=>{
      const capabilities = model.capabilities || [];
      return '<article class="ai-model-profile-card" data-model-provider="'+escapeHtml(model.provider_key)+'" data-model-capabilities="'+escapeHtml(capabilities.join(" "))+'"><div><strong>'+escapeHtml(model.display_name)+'</strong><small>'+escapeHtml(model.provider_name)+' · '+escapeHtml(model.model_key)+'</small><div class="ai-provider-capabilities">'+capabilities.map((cap)=>'<span>'+escapeHtml(cap.replaceAll("_"," "))+'</span>').join("")+'</div></div><span class="integration-state state-'+escapeHtml(model.status)+'">'+escapeHtml(model.status.toUpperCase())+'</span><small>'+escapeHtml(model.context_window || "Context window not set")+' · EXECUTION DISABLED</small></article>';
    }).join("") : '<div class="integration-empty">No model profiles configured.</div>';
    $("#ai-routing-profiles").innerHTML = routes.length ? routes.map((route)=>
      '<article class="ai-routing-profile-card"><div><strong>'+escapeHtml(route.name)+'</strong><small>'+escapeHtml(route.purpose)+' · Version '+escapeHtml(route.version_number)+'</small></div><span class="integration-state state-'+escapeHtml(route.status)+'">'+escapeHtml(route.status.toUpperCase())+'</span><small>Primary: '+escapeHtml(models.find((model)=>model.id===route.primary_model_profile_id)?.display_name || route.primary_model_profile_id)+' · '+escapeHtml((route.fallback_profile_ids || []).length)+' fallback(s) · EXECUTION DISABLED</small><button class="mini-button" type="button" data-preview-ai-route="'+escapeHtml(route.id)+'">Preview route</button></article>'
    ).join("") : '<div class="integration-empty">No routing profiles configured.</div>';
    $("#ai-provider-events").innerHTML = (result.events || []).length ? result.events.map((event)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(event.event_type)+'</strong><small>'+escapeHtml(event.created_at)+'</small></div><span class="integration-state state-catalog">'+escapeHtml(event.connection_id || "Policy")+'</span></article>'
    ).join("") : '<div class="integration-empty">No AI provider configuration events recorded.</div>';
    filterAIProviders();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0020 is available before using AI Providers.";
  }
};
const filterAIProviders = () => {
  const query = state.query.trim().toLowerCase();
  const modelQuery = $("#ai-model-search").value.trim().toLowerCase();
  const provider = $("#ai-model-provider-filter").value;
  const capability = $("#ai-model-capability-filter").value;
  for (const selector of ["#ai-provider-catalog","#ai-provider-connections","#ai-routing-profiles","#ai-provider-events"]) {
    for (const item of $(selector).children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  }
  for (const item of $("#ai-model-profiles").children) {
    const text = item.textContent.toLowerCase();
    const matchesGlobal = !query || text.includes(query);
    const matchesModel = !modelQuery || text.includes(modelQuery);
    const matchesProvider = !provider || item.dataset.modelProvider === provider;
    const capabilities = (item.dataset.modelCapabilities || "").split(/\s+/);
    const matchesCapability = !capability || capabilities.includes(capability);
    item.hidden = !(matchesGlobal && matchesModel && matchesProvider && matchesCapability);
  }
};
const loadMCPRegistry = async () => {
  loadIntegrationRecovery();
  loadIntegrationVersions();
  const notice = $("#mcp-notice");
  try {
    const result = await api("/api/mcp");
    state.mcpRegistry = result;
    const servers = result.servers || [];
    const tools = result.tools || [];
    $("#mcp-summary").innerHTML = [
      ["SERVERS", servers.length],
      ["REVIEWED / TRUSTED", servers.filter((item)=>["reviewed","trusted"].includes(item.trust_level)).length],
      ["TOOL METADATA", tools.length],
      ["ENABLED TOOLS", tools.filter((item)=>Number(item.enabled)===1).length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#mcp-servers").innerHTML = servers.length ? servers.map((server)=>{
      const serverTools = tools.filter((item)=>item.server_id===server.id);
      const scopes = server.granted_scopes || [];
      const trustOptions = ["unreviewed","reviewed","trusted"].map((value)=>'<option value="'+value+'" '+(server.trust_level===value?"selected":"")+'>'+value.toUpperCase()+'</option>').join("");
      const statusOptions = ["configured","disabled","revoked"].map((value)=>'<option value="'+value+'" '+(server.status===value?"selected":"")+'>'+value.toUpperCase()+'</option>').join("");
      const credentialForm = server.status === "revoked" ? '<small>Server revoked. Credentials should be removed.</small>' :
        '<form class="mcp-credential-form" data-mcp-credential="'+escapeHtml(server.id)+'"><label>Server credential<input name="credential" type="password" autocomplete="new-password" maxlength="16384" required placeholder="Store or rotate encrypted credential"></label><button class="mini-button" type="submit">'+(server.credential_stored?"Rotate credential":"Store encrypted credential")+'</button></form>';
      const toolForm = server.status === "revoked" ? "" :
        '<details class="mcp-tool-editor"><summary>Register tool metadata</summary><form class="mcp-tool-form" data-mcp-tool-form="'+escapeHtml(server.id)+'"><label>Tool name<input name="name" maxlength="120" required placeholder="tool_name"></label><label>Description<input name="description" maxlength="2000" placeholder="What this tool is intended to do"></label><label>Risk<select name="risk_level"><option value="read">Read</option><option value="write">Write</option><option value="sensitive">Sensitive</option><option value="external_execution">External execution</option><option value="paid_ai">Paid AI</option></select></label><label>Input schema JSON<textarea name="input_schema" rows="5" required>{"type":"object","properties":{}}</textarea></label><label>Output schema JSON<textarea name="output_schema" rows="4">{"type":"object","properties":{}}</textarea></label><button class="mini-button" type="submit">Save disabled tool metadata</button></form></details>';
      return '<article class="mcp-server-card"><div class="mcp-server-heading"><div><strong>'+escapeHtml(server.name)+'</strong><small>'+escapeHtml(server.transport.replaceAll("_"," "))+' · '+escapeHtml(server.endpoint_url)+'</small></div><span class="integration-state state-'+escapeHtml(server.health_status)+'">'+escapeHtml(server.health_status.toUpperCase())+'</span></div><div class="mcp-server-meta"><span>Trust: '+escapeHtml(server.trust_level)+'</span><span>Tools: '+escapeHtml(server.tool_count)+'</span><span>Credential: '+(server.credential_stored?"Encrypted":"Not stored")+'</span><span>Execution: DISABLED</span></div><div class="mcp-scope-list">'+scopes.map((scope)=>'<span>'+escapeHtml(scope)+'</span>').join("")+'</div><div class="mcp-server-controls"><label>Trust<select data-mcp-trust="'+escapeHtml(server.id)+'">'+trustOptions+'</select></label><label>Status<select data-mcp-status="'+escapeHtml(server.id)+'">'+statusOptions+'</select></label></div>'+credentialForm+(server.credential_stored?'<button class="mini-button" type="button" data-revoke-mcp-credential="'+escapeHtml(server.id)+'">Revoke credential</button>':'')+toolForm+'</article>';
    }).join("") : '<div class="integration-empty">No MCP servers registered. Add endpoint metadata to start a reviewable registry.</div>';
    $("#mcp-tools").innerHTML = tools.length ? tools.map((tool)=>
      '<article class="mcp-tool-card"><div><strong>'+escapeHtml(tool.tool_name)+'</strong><small>'+escapeHtml(tool.server_name)+' · '+escapeHtml(tool.description || "No description")+'</small></div><div class="mcp-tool-meta"><span class="integration-state state-blocked">'+escapeHtml(tool.risk_level.toUpperCase())+'</span><span class="integration-state state-blocked">DISABLED</span></div><button class="mini-button" type="button" data-preview-mcp-tool="'+escapeHtml(tool.id)+'">Preview schema</button></article>'
    ).join("") : '<div class="integration-empty">No tool metadata registered.</div>';
    $("#mcp-events").innerHTML = (result.events || []).length ? result.events.map((event)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(event.event_type)+'</strong><small>'+escapeHtml(event.created_at)+'</small></div><span class="integration-state state-catalog">'+escapeHtml(event.server_id || "Registry")+'</span></article>'
    ).join("") : '<div class="integration-empty">No MCP registry events recorded.</div>';
    filterMCP();
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error.message + " Confirm migration 0021 is available before using MCP.";
  }
};
const loadGitHubWorkspace = async () => {
  const notice = $("#github-workspace-notice");
  try {
    const [connectionsResult, syncResult] = await Promise.all([
      api("/api/provider-connections"),
      api("/api/provider-sync-state")
    ]);
    const connections = (connectionsResult.connections || []).filter((item)=>item.provider_key==="github");
    const repositories = [];
    let offset = 0, total = 0, inventoryComplete = false;
    for (let page = 0; page < 100; page++) {
      const result = await api("/api/resources?provider=github&type=repository&limit=100&offset="+offset);
      total = Number(result.total || 0);
      repositories.push(...(result.resources || []).filter((item)=>item.resource_type==="repository"));
      if (result.next_offset === null || result.next_offset === undefined) { inventoryComplete = true; break; }
      const next = Number(result.next_offset);
      if (!Number.isSafeInteger(next) || next <= offset || next > 10000) break;
      offset = next;
    }
    const sync = (syncResult.sync || []).filter((item)=>item.provider_key==="github");
    state.githubWorkspaceData = { connections, repositories, sync, inventoryComplete };
    $("#github-workspace-summary").innerHTML = [
      ["CONNECTED ORGANIZATIONS",connections.filter((item)=>item.status==="connected").length],
      ["DISCOVERED REPOSITORIES",total],
      ["SYNC RECORDS",sync.length]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#github-connections").innerHTML = connections.length ? connections.map((item)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(item.display_name)+'</strong><small>'+escapeHtml(item.external_account_id)+' · GitHub App installation</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(String(item.status).replaceAll("_"," ").toUpperCase())+'</span>'+(item.status==="connected"?'<button class="mini-button" type="button" data-github-discover="repository" data-connection="'+escapeHtml(item.id)+'">Discover repositories</button>':'')+'<button class="mini-button" type="button" data-view="integrations">Manage connection</button></div></article>'
    ).join("") : '<div class="integration-empty">No GitHub organization is connected. Open Integrations to install or reconnect the GitHub App.</div>';
    $("#github-repository-count").textContent = total+" repositories";
    $("#github-repositories").innerHTML = repositories.length ? repositories.map((item)=>{
      const href = safeHttpUrl(item.canonical_url);
      const link = href && new URL(href).protocol === "https:" ? '<a href="'+escapeHtml(href)+'" target="_blank" rel="noopener noreferrer">Open repository ↗</a>' : "";
      return '<article class="integration-row"><div><strong>'+escapeHtml(item.display_name)+'</strong><small>'+escapeHtml(item.workspace_name || "Unassigned workspace")+' · '+escapeHtml(item.environment)+' · Updated '+escapeHtml(item.last_synced_at || "not synced")+'</small></div><div class="provider-discovery-actions"><span class="integration-state state-'+escapeHtml(item.status)+'">'+escapeHtml(item.status.toUpperCase())+'</span>'+link+'<button class="mini-button" type="button" data-view="integrations">Open engineering review</button></div></article>';
    }).join("") : '<div class="integration-empty">No repositories have been discovered yet. Connect a GitHub organization and run repository discovery.</div>';
    notice.textContent = (inventoryComplete ? "Complete" : "Partial, capped") + " read-only GitHub inventory loaded. Pull requests, branches, commits and workflow runs are available in Integrations; write operations are not enabled.";
  } catch (error) {
    notice.textContent = error.message + " GitHub organization inventory could not be loaded.";
    $("#github-connections").textContent = "GitHub connections unavailable.";
    $("#github-repositories").textContent = "Repository inventory unavailable.";
  }
};
const loadOrganization = async () => {
  const notice = $("#organization-notice");
  try {
    const result = await api("/api/admin");
    state.adminData = result;
    void loadAnnouncements();
    const profile = result.profile || {};
    const members = result.members || [];
    const roles = (result.roles || []).reduce((groups, item) => {
      const existing = groups.find((group) => group.role === item.role);
      if (existing) existing.permissions.push(item.permission_key);
      else groups.push({ role: item.role, permissions: [item.permission_key] });
      return groups;
    }, []);
    $("#organization-summary").innerHTML = [
      ["MEMBERSHIP RECORDS", members.length],
      ["DEFINED ROLES", roles.length],
      ["LEGACY MEMBERSHIP SUMMARY", result.membership_management_enabled ? "ENABLED" : "READ ONLY"]
    ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
    $("#organization-profile").innerHTML = '<article class="integration-row"><div><strong>'+escapeHtml(profile.organization_display_name || "Organization name not set")+'</strong><small>Timezone: '+escapeHtml(profile.timezone || "Not configured")+' · Contact: '+escapeHtml(profile.contact_label || "Not configured")+'</small></div><span class="integration-state state-catalog">OWNER SCOPE</span></article>';
    $("#organization-members").innerHTML = members.length ? members.map((member)=>
      '<article class="integration-row"><div><strong>'+(member.role === "owner" ? "Workspace owner" : "Workspace member")+'</strong><small>Membership created '+escapeHtml(member.created_at || "date unavailable")+'</small></div><span class="integration-state state-'+(member.status==="active"?"healthy":"attention")+'">'+escapeHtml(String(member.role).toUpperCase())+' · '+escapeHtml(String(member.status).toUpperCase())+'</span></article>'
    ).join("") : '<div class="integration-empty">No membership records are available.</div>';
    $("#organization-membership-status").textContent = result.membership_management_enabled
      ? "Legacy membership lifecycle controls are available."
      : "This panel is a read-only legacy owner-scoped summary. Use the active organization selector above to manage canonical tenant members, roles, invitations and audit history. Invitation delivery is manual.";
    $("#organization-roles").innerHTML = roles.length ? roles.map((group)=>
      '<article class="integration-row"><div><strong>'+escapeHtml(group.role.toUpperCase())+'</strong><small>'+escapeHtml(group.permissions.join(" · "))+'</small></div><span class="integration-state state-catalog">'+escapeHtml(group.permissions.length)+' PERMISSIONS</span></article>'
    ).join("") : '<div class="integration-empty">No role permissions are configured.</div>';
    notice.textContent = "Legacy owner-scoped profile loaded. Select an active canonical organization above to manage tenant members, roles, invitations and audit history.";
  } catch (error) {
    notice.textContent = error.message + " Organization data could not be loaded.";
    $("#organization-profile").textContent = "Organization profile unavailable.";
    $("#organization-members").textContent = "Membership data unavailable.";
    $("#organization-roles").textContent = "Role catalog unavailable.";
  }
  await loadOrganizationTenantContext();
};
const activateOrganizationContext = async (organizationId) => {
  const notice = $("#organization-context-notice");
  const selectedId = String(organizationId || "").trim();
  $("#organization-id").value = selectedId;
  if (!selectedId) {
    notice.textContent = "Select an active organization associated with your signed-in identity.";
    await loadOrganizationInvitations();
    await loadOrganizationMembers();
    return;
  }
  try {
    const result = await api("/api/organization-context?organization_id=" + encodeURIComponent(selectedId));
    const organization = result.organization || {};
    notice.textContent = "Active organization: " + (organization.organization_name || selectedId) +
      " · Your role: " + String(organization.role || "member").toUpperCase();
    await loadOrganizationInvitations();
    await loadOrganizationMembers();
  } catch (error) {
    $("#organization-id").value = "";
    notice.textContent = error.message + " This organization is not available to the signed-in identity.";
    await loadOrganizationInvitations();
    await loadOrganizationMembers();
  }
};
const loadOrganizationTenantContext = async () => {
  const select = $("#organization-context-select");
  const notice = $("#organization-context-notice");
  const previous = $("#organization-id").value.trim();
  select.disabled = true;
  notice.textContent = "Loading organizations for the signed-in identity…";
  try {
    const result = await api("/api/organization-memberships");
    const memberships = Array.isArray(result.memberships) ? result.memberships : [];
    select.innerHTML = '<option value="">Select an active organization</option>' + memberships.map((membership) =>
      '<option value="' + escapeHtml(membership.organization_id) + '">' +
      escapeHtml(membership.organization_name) + ' · ' + escapeHtml(String(membership.role).toUpperCase()) +
      '</option>'
    ).join("");
    const retained = memberships.find((membership) => membership.organization_id === previous);
    if (retained) select.value = retained.organization_id;
    else if (memberships.length === 1) select.value = memberships[0].organization_id;
    else select.value = "";
    if (!memberships.length) {
      $("#organization-id").value = "";
      $("#organization-bootstrap-panel").hidden = false;
      notice.textContent = "No active organization memberships are linked to this signed-in identity yet.";
      await loadOrganizationInvitations();
      await loadOrganizationMembers();
    } else if (!select.value) {
      $("#organization-bootstrap-panel").hidden = true;
      $("#organization-id").value = "";
      notice.textContent = "Choose one of your " + memberships.length + " active organizations to continue.";
      await loadOrganizationInvitations();
      await loadOrganizationMembers();
    } else {
      $("#organization-bootstrap-panel").hidden = true;
      await activateOrganizationContext(select.value);
    }
  } catch (error) {
    $("#organization-bootstrap-panel").hidden = true;
    $("#organization-id").value = "";
    select.innerHTML = '<option value="">Organization memberships unavailable</option>';
    notice.textContent = error.message + " Organization selection could not be loaded.";
    await loadOrganizationInvitations();
    await loadOrganizationMembers();
  } finally {
    select.disabled = false;
  }
};
const loadOrganizationInvitations = async () => {
  const organizationId = $("#organization-id").value.trim();
  const list = $("#organization-invitations");
  if (!organizationId) {
    list.innerHTML = '<div class="integration-empty">Select an active organization above to load invitations.</div>';
    return;
  }
  list.innerHTML = '<div class="command-loading">Loading organization invitations…</div>';
  try {
    const result = await api("/api/organizations/"+encodeURIComponent(organizationId)+"/invitations");
    list.innerHTML = (result.invitations || []).map((invitation) =>
      '<article class="integration-row"><div><strong>'+escapeHtml(String(invitation.role).toUpperCase())+' · '+escapeHtml(String(invitation.status).toUpperCase())+'</strong><small>Expires '+escapeHtml(invitation.expires_at)+' · Created '+escapeHtml(invitation.created_at)+'</small></div>' +
      (invitation.status === "pending" ? '<button class="secondary-button" type="button" data-revoke-organization-invitation="'+escapeHtml(invitation.id)+'">Revoke</button>' : '<span class="integration-state state-catalog">HISTORY</span>') +
      '</article>'
    ).join("") || '<div class="integration-empty">No invitations have been created for this organization.</div>';
  } catch (error) {
    list.textContent = error.message + " Confirm that the canonical organization ID is provisioned and your membership is active.";
  }
};
const loadOrganizationMembers = async () => {
  const organizationId = $("#organization-id").value.trim();
  const list = $("#organization-tenant-members");
  const audit = $("#organization-audit-events");
  if (organizationId.length < 16 || organizationId.length > 80) {
    list.innerHTML = '<div class="integration-empty">Load your organizations above and select an active organization before loading members.</div>';
    audit.innerHTML = '<div class="integration-empty">Organization audit events require a provisioned tenant ID.</div>';
    return;
  }
  list.innerHTML = '<div class="command-loading">Loading organization members…</div>';
  audit.innerHTML = '<div class="command-loading">Loading organization audit events…</div>';
  try {
    const [memberData, auditData] = await Promise.all([
      api("/api/organizations/" + encodeURIComponent(organizationId) + "/members"),
      api("/api/organizations/" + encodeURIComponent(organizationId) + "/audit-events")
    ]);
    list.innerHTML = (memberData.members || []).map((member) => {
      const subject = String(member.subject_id || "");
      const role = String(member.role || "viewer");
      const status = String(member.status || "invited");
      const editable = ["active", "suspended"].includes(status);
      const roleOptions = ["owner", "administrator", "operator", "viewer"].map((value) =>
        '<option value="' + value + '"' + (value === role ? " selected" : "") + '>' + value.toUpperCase() + '</option>'
      ).join("");
      const statusOptions = ["active", "suspended", "revoked"].map((value) =>
        '<option value="' + value + '"' + (value === status ? " selected" : "") + '>' + value.toUpperCase() + '</option>'
      ).join("");
      return '<article class="integration-row" data-organization-member="' + escapeHtml(subject) + '">' +
        '<div><strong>' + escapeHtml(role.toUpperCase()) + ' · ' + escapeHtml(status.toUpperCase()) + '</strong>' +
        '<small>Access subject: ' + escapeHtml(subject) + '</small>' +
        '<small>Joined: ' + escapeHtml(member.joined_at || "Not recorded") + '</small></div>' +
        (editable
          ? '<div class="organization-member-controls"><label>Role<select data-organization-member-role>' + roleOptions + '</select></label>' +
            '<label>Status<select data-organization-member-status>' + statusOptions + '</select></label>' +
            '<button class="secondary-button" type="button" data-save-organization-member>Save membership</button></div>'
          : '<span class="integration-state state-catalog">NO DIRECT EDIT</span>') +
        '</article>';
    }).join("") || '<div class="integration-empty">No organization memberships have been recorded.</div>';
    audit.innerHTML = (auditData.events || []).map((event) =>
      '<article class="integration-row"><div><strong>' + escapeHtml(event.event_type || "Organization event") + '</strong>' +
      '<small>Actor: ' + escapeHtml(event.actor_subject || "Unavailable") + '</small>' +
      '<small>Target: ' + escapeHtml(event.target_subject || "—") + ' · ' + escapeHtml(event.created_at || "") + '</small>' +
      '<small>' + escapeHtml(JSON.stringify(event.details || {})) + '</small></div>' +
      '<span class="integration-state state-catalog">AUDITED</span></article>'
    ).join("") || '<div class="integration-empty">No organization governance events have been recorded.</div>';
  } catch (error) {
    list.textContent = error.message + " Confirm that the canonical organization and active administrator membership are provisioned.";
    audit.textContent = "Organization audit events are unavailable until tenant access is authorized.";
  }
};
const renderAnnouncements = () => {
  const renderRows = (items, allowActions) => items.length ? items.map((item) => {
    const status = String(item.status || "published").toUpperCase();
    const actions = allowActions && state.canManageAnnouncements
      ? '<div class="announcement-actions">'+(item.status === "draft" ? '<button class="secondary-button" type="button" data-announcement-action="edit" data-announcement-id="'+escapeHtml(item.id)+'">Edit</button><button class="secondary-button" type="button" data-announcement-action="publish" data-announcement-id="'+escapeHtml(item.id)+'">Publish</button>' : '')+(item.status !== "archived" ? '<button class="secondary-button" type="button" data-announcement-action="archive" data-announcement-id="'+escapeHtml(item.id)+'">Archive</button>' : '')+'</div>'
      : '<span class="integration-state state-active">'+escapeHtml(status)+'</span>';
    return '<article class="notification-row announcement-row"><div class="notification-copy"><span class="notification-category">'+escapeHtml(status)+'</span><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.body || "")+'</p><small>'+escapeHtml(item.published_at || item.updated_at || item.created_at || "")+'</small></div>'+actions+'</article>';
  }).join("") : '<div class="integration-empty">'+(allowActions && state.canManageAnnouncements ? "No announcements yet. Create a draft in Administration." : "No workspace announcements have been published.")+'</div>';
  const published = state.announcements.filter((item) => item.status === "published");
  $("#announcements-list").innerHTML = renderRows(published, false);
  $("#admin-announcements-list").innerHTML = renderRows(state.announcements, true);
};

const loadAnnouncements = async () => {
  try {
    const result = await api("/api/announcements");
    state.announcements = Array.isArray(result.announcements) ? result.announcements : [];
    state.canManageAnnouncements = result.can_manage === true;
    renderAnnouncements();
  } catch (error) {
    state.announcements = [];
    state.canManageAnnouncements = false;
    renderAnnouncements();
    const target = state.view === "admin" ? $("#admin-notice") : $("#notifications-notice");
    if (!target.textContent) target.textContent = error.message || "Announcements are unavailable.";
  }
};

const renderNotifications = () => {
  const unread = Number(state.notificationUnreadCount || 0);
  for (const selector of ["#notifications-count", "#nav-notification-count"]) {
    const badge = $(selector);
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.hidden = unread === 0;
  }
  $("#notifications-unread-summary").textContent = String(unread);
  $("#notifications-total-summary").textContent = String(state.notifications.length);
  const list = $("#notifications-list");
  list.innerHTML = state.notifications.length ? state.notifications.map((item) => {
    const unreadItem = !item.read_at;
    return '<article class="notification-row '+(unreadItem ? "notification-unread" : "")+'"><div class="notification-copy"><span class="notification-category">'+escapeHtml(String(item.category || "system").toUpperCase())+'</span><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.message || "")+'</p><small>'+escapeHtml(item.created_at || "")+'</small></div>'+(unreadItem ? '<button class="secondary-button" type="button" data-notification-read="'+escapeHtml(item.id)+'">Mark read</button>' : '<span class="integration-state state-active">READ</span>')+'</article>';
  }).join("") : '<div class="integration-empty">No notifications yet. New approval requests and warning/critical monitoring incidents will appear here.</div>';
};

const loadNotifications = async () => {
  const notice = $("#notifications-notice");
  try {
    const result = await api("/api/notifications");
    state.notifications = Array.isArray(result.notifications) ? result.notifications : [];
    state.notificationUnreadCount = Number(result.unread_count || 0);
    notice.textContent = "";
    renderNotifications();
    void loadAnnouncements();
  } catch (error) {
    state.notifications = [];
    state.notificationUnreadCount = 0;
    renderNotifications();
    notice.textContent = error.message || "Notifications are unavailable.";
  }
};

const renderAccessReviewList = (reviews = []) => {
  const list = $("#admin-access-reviews-list");
  list.innerHTML = reviews.length ? reviews.map((review) =>
    '<article class="integration-list-row"><div><strong>'+escapeHtml(review.title)+'</strong><small>'+escapeHtml(review.status)+' · '+Number(review.item_count || 0)+' members · '+Number(review.pending_count || 0)+' pending</small></div><button class="secondary-button" type="button" data-access-review-open="'+escapeHtml(review.id)+'">Review details</button></article>'
  ).join("") : '<div class="integration-empty">No access reviews yet. Start a review to snapshot current workspace memberships.</div>';
};
const loadAccessReviews = async () => {
  const list = $("#admin-access-reviews-list");
  try {
    const result = await api("/api/admin/access-reviews");
    renderAccessReviewList(Array.isArray(result.reviews) ? result.reviews : []);
  } catch (error) {
    list.innerHTML = '<div class="integration-empty">'+escapeHtml(error.message || "Access reviews are unavailable.")+'</div>';
  }
};
const loadAccessReviewDetail = async (reviewId) => {
  const panel = $("#admin-access-review-detail");
  panel.innerHTML = '<div class="loading">Loading access review…</div>';
  try {
    const review = await api("/api/admin/access-reviews/" + encodeURIComponent(reviewId));
    const cycle = review.cycle || {};
    panel.innerHTML = '<div class="access-review-detail-heading"><h4>'+escapeHtml(cycle.title || "Access review")+'</h4><p>'+escapeHtml(cycle.status || "")+' · '+Number(review.pending_count || 0)+' pending · '+Number(review.drift_count || 0)+' membership changes since snapshot</p></div>' +
      (review.items || []).map((item) => '<form class="access-review-item admin-form" data-access-review-item="'+escapeHtml(item.id)+'" data-review-id="'+escapeHtml(cycle.id)+'"><div><strong>'+escapeHtml(item.subject_id)+'</strong><small>Snapshot: '+escapeHtml(item.snapshot_role)+' / '+escapeHtml(item.snapshot_status)+' · Current: '+escapeHtml(item.current_role || "missing")+' / '+escapeHtml(item.current_status || "missing")+(item.changed_since_snapshot || item.member_missing ? ' · CHANGED' : '')+'</small></div><label>Decision<select name="decision" required><option value="retain" '+(item.decision==="retain"?"selected":"")+'>Retain</option><option value="revoke" '+(item.decision==="revoke"?"selected":"")+'>Recommend revoke</option><option value="change_role" '+(item.decision==="change_role"?"selected":"")+'>Recommend role change</option><option value="follow_up" '+(item.decision==="follow_up"?"selected":"")+'>Follow up</option></select></label><label>Recommended role<select name="decision_role"><option value="">Not applicable</option>'+["owner","administrator","operator","viewer"].map((role)=>'<option value="'+role+'" '+(item.decision_role===role?"selected":"")+'>'+role+'</option>').join("")+'</select></label><label>Notes<textarea name="notes" maxlength="1000" rows="2">'+escapeHtml(item.notes || "")+'</textarea></label><button class="secondary-button" type="submit" '+(cycle.status!=="in_progress"?"disabled":"")+'>Save decision</button></form>').join("") +
      '<div class="access-review-events"><h5>Immutable review history</h5>'+((review.events || []).map((event)=>'<p><strong>'+escapeHtml(event.event_type)+'</strong> · '+escapeHtml(event.actor_subject)+' · '+escapeHtml(event.created_at)+'</p>').join("") || '<p>No events recorded.</p>')+'</div>' +
      (review.can_complete ? '<button class="primary-button" type="button" data-access-review-complete="'+escapeHtml(cycle.id)+'">Complete review (Owner)</button>' : "");
  } catch (error) {
    panel.textContent = error.message || "Access review details could not be loaded.";
  }
};



const loadAdmin = async () => {
  loadRetentionPolicies();
  loadRecoveryPlans();
  loadBusinessContinuityPlans();
  loadCriticalResourcePriorities();
  loadIncidentRecoveryCoordination();
  loadDashboardWidgets();
  loadContextualHelp();
  const notice = $("#admin-notice");
  try {
    const result = await api("/api/admin");
    state.adminData = result;
    const profile = result.profile || {};
    const preferences = result.preferences || {};
    const notifications = result.notifications || {};
    const theme = preferences.theme || "system";
    const useLight = theme === "light" || (theme === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches);
    document.body.classList.toggle("light", Boolean(useLight));
    document.body.classList.toggle("compact", preferences.density === "compact");
    const profileForm = $("#admin-profile-form");
    const preferenceForm = $("#admin-preferences-form");
    const notificationForm = $("#admin-notifications-form");
    for (const key of ["organization_display_name","contact_label","timezone"]) profileForm.elements[key].value = profile[key] || "";
    for (const key of ["theme","density","date_format","default_landing_view"]) preferenceForm.elements[key].value = preferences[key] || preferenceForm.elements[key].options[0].value;
    notificationForm.elements.tasks.checked = Number(notifications.in_app_tasks) === 1;
    notificationForm.elements.approvals.checked = Number(notifications.in_app_approvals) === 1;
    notificationForm.elements.security.checked = Number(notifications.in_app_security) === 1;
    notificationForm.elements.automation.checked = Number(notifications.in_app_automation) === 1;
    notificationForm.elements.announcements.checked = Number(notifications.in_app_announcements) === 1;
    $("#admin-roles").innerHTML = (result.roles || []).reduce((groups, item) => {
      const existing = groups.find((group) => group.role === item.role);
      if (existing) existing.permissions.push(item.permission_key);
      else groups.push({ role: item.role, permissions: [item.permission_key] });
      return groups;
    }, []).map((group) => '<article class="admin-role-card"><strong>'+escapeHtml(group.role.toUpperCase())+'</strong><small>'+escapeHtml(group.permissions.join(" · "))+'</small></article>').join("");
    $("#admin-members").innerHTML = (result.members || []).map((member) =>
      '<div class="admin-member-row"><strong>'+(member.role === "owner" ? "Workspace owner" : "Workspace member")+'</strong><span>'+escapeHtml(member.role.toUpperCase())+' · '+escapeHtml(member.status.toUpperCase())+'</span></div>'
    ).join("") || '<div class="integration-empty">No membership records.</div>';
    $("#admin-events").innerHTML = (result.events || []).map((event) =>
      '<div class="integration-list-row"><div><strong>'+escapeHtml(event.event_type)+'</strong><small>'+escapeHtml(event.target_type)+' · '+escapeHtml(event.created_at)+'</small></div><span class="integration-state state-active">RECORDED</span></div>'
    ).join("") || '<div class="integration-empty">No administrative changes recorded.</div>';
    void loadAccessReviews();
    notice.textContent = result.membership_management_enabled ? "" : "Role definitions are read-only. Member invitations and delegated access are not enabled.";
  } catch (error) { notice.textContent = error.message + " Confirm migration 0022 is available."; }
};
const loadSecurity = async () => {
  const notice=$("#security-notice");
  const controls=$("#security-controls");
  const actions=$("#security-actions");
  const activity=$("#security-activity");
  notice.textContent="Refreshing owner-scoped security posture…";
  controls.innerHTML='<div class="command-loading">Checking security controls…</div>';
  actions.innerHTML='<div class="command-loading">Checking governance actions…</div>';
  activity.innerHTML='<div class="command-loading">Loading security activity…</div>';
  const capabilityBoundaries=[
    {module:"Task Engine",state:"MANUAL RECORDS ONLY",detail:"Tasks, dependencies, comments, templates, and manual run records are supported; no autonomous dispatcher.",view:"tasks"},
    {module:"Organization",state:"MEMBERSHIP & INVITATION GOVERNANCE",detail:"Owner/admin membership management, expiring invitations, tenant-scoped audit events and last-owner protection are implemented; complete identity provisioning and authenticated runtime acceptance remain open.",view:"admin"},
    {module:"GitHub",state:"READ-ONLY INVENTORY",detail:"GitHub App connection and supported organization/repository discovery are available; repository write operations are not exposed.",view:"integrations"},
    {module:"AI Workforce",state:"PROFILES / ASSIGNMENTS ONLY",detail:"Agent profiles, status, and task assignments are available; model inference and autonomous agent execution are disabled.",view:"workforce"},
    {module:"Central Agent",state:"OWNER INTAKE ONLY",detail:"Owner intake and read-only context are available; autonomous delegation, model inference, and side effects are disabled.",view:"central-agent"},
    {module:"Orchestrator",state:"PLANNING ONLY",detail:"Dependency-aware plans and readiness records are available; no agent dispatch or execution.",view:"orchestrator"},
    {module:"Automation",state:"DRY-RUN ONLY",detail:"Versioned workflows and dry-run plans are supported; schedules and event triggers remain disabled.",view:"automation"},
    {module:"AI Providers",state:"CONFIGURATION ONLY",detail:"Encrypted credentials, model profiles, and routing profiles are configuration records; paid AI and inference are disabled.",view:"ai-providers"},
    {module:"MCP",state:"REGISTRY ONLY",detail:"Server trust review and tool metadata are supported; remote discovery and tool execution are disabled.",view:"mcp"},
    {module:"Monitoring",state:"ON-DEMAND VISIBILITY",detail:"Health summaries and incident lifecycle are available; scheduled probes and alert delivery are not active.",view:"monitoring"},
    {module:"Administration",state:"OWNER SETTINGS & MEMBER GOVERNANCE",detail:"Owner profile, workspace preferences, notification settings, organization membership and invitations are supported; application session/device inventory and full recovery controls remain incomplete.",view:"admin"},
    {module:"Messenger",state:"MESSAGE RECORDS",detail:"Conversations, messages, and read state are supported; real-time delivery and notification routing are not active.",view:"messenger"},
    {module:"Knowledge",state:"OWNER LIBRARY",detail:"Owner-scoped documents, search, and immutable versions are supported; external source fetching is not automatic.",view:"knowledge"},
    {module:"AI Offices",state:"COORDINATION METADATA",detail:"Office membership, resource links, and handoffs are stored; cross-application execution is not enabled.",view:"ai-offices"}
  ];
  $("#security-capability-boundaries").innerHTML=capabilityBoundaries.map((item)=>'<article class="security-control-card"><div><strong>'+escapeHtml(item.module)+'</strong><small>'+escapeHtml(item.detail)+'</small></div><span class="security-state unknown">'+escapeHtml(item.state)+'</span><button class="mini-button" type="button" data-security-view="'+escapeHtml(item.view)+'" aria-label="Open '+escapeHtml(item.module)+'">↗</button></article>').join("");
  const correlationWindow = Number($("#security-correlation-window")?.value || 24);
  const correlationMinimum = Number($("#security-correlation-minimum")?.value || 3);
  const correlationResult = await api("/api/security/events?window_hours=" + correlationWindow + "&minimum_events=" + correlationMinimum).catch((error) => ({ error: error.message }));
  const correlatedContainer = $("#security-correlated-events");
  if (correlatedContainer) {
    if (correlationResult.error) correlatedContainer.innerHTML = '<div class="command-empty">Correlated security events are unavailable: '+escapeHtml(correlationResult.error)+'</div>';
    else {
      const correlated = correlationResult.events || [];
      correlatedContainer.innerHTML = correlated.length ? correlated.map((item) => '<div class="command-activity-row"><span class="command-activity-dot attention"></span><div><strong>'+escapeHtml(item.action)+' · '+escapeHtml(item.result.toUpperCase())+'</strong><small>'+escapeHtml([item.target_type,item.target_id,item.provider_key,item.event_count+" events",item.actor_count+" actors"].filter(Boolean).join(" · "))+'</small></div><span class="command-activity-kind">'+escapeHtml(item.last_seen_at || "Correlated")+'</span><button class="mini-button" type="button" data-security-create-incident data-action="'+escapeHtml(item.action)+'" data-target-type="'+escapeHtml(item.target_type)+'" data-target-id="'+escapeHtml(item.target_id || "")+'" data-provider-key="'+escapeHtml(item.provider_key || "")+'" data-result="'+escapeHtml(item.result)+'" aria-label="Open security incident">Open incident</button></div>').join("") : '<div class="command-empty">No repeated failed or denied audit events meet this threshold in the selected window.</div>';
    }
  }
  const [operationsResult,adminResult,approvalsResult,connectionsResult,mcpResult,monitoringResult,auditResult,approvalEventsResult,vaultResult,securityIncidentsResult]=await Promise.allSettled([
    api("/api/operations"),api("/api/admin"),api("/api/approvals"),api("/api/provider-connections"),
    api("/api/mcp"),api("/api/monitoring/overview"),api("/api/audit-events"),api("/api/approval-events"),api("/api/security/credential-vault-status"),api("/api/security/incidents")
  ]);
  const vault = vaultResult.status === "fulfilled" ? vaultResult.value.credential_vault : null;
  const vaultTotal = Number(vault?.total_credentials || 0);
  const vaultRotation = Number(vault?.rotation_required_count || 0);
  const vaultUnavailable = Number(vault?.unavailable_credential_count || 0);
  $("#security-credential-vault").textContent = vault
    ? `${vault.algorithm || "Encryption"} · active key v${vault.active_key_version ?? "not configured"} · ${vault.configuration_status || "unknown"} · ${vaultTotal} encrypted credential(s) · ${vaultRotation} require rotation · ${vaultUnavailable} unavailable with configured keys · rotation execution disabled.`
    : "Credential vault inventory unavailable. No secret values are displayed.";
  const operations=operationsResult.status==="fulfilled"?operationsResult.value:null;
  const admin=adminResult.status==="fulfilled"?adminResult.value:null;
  const approvals=approvalsResult.status==="fulfilled"?approvalsResult.value.approvals||[]:[];
  const connections=connectionsResult.status==="fulfilled"?connectionsResult.value.connections||[]:[];
  const mcp=mcpResult.status==="fulfilled"?mcpResult.value:null;
  const monitoring=monitoringResult.status==="fulfilled"?monitoringResult.value.monitoring:null;
  const pending=approvals.filter((item)=>item.status==="pending");
  const providerIssues=connections.filter((item)=>item.status!=="connected");
  const servers=mcp?.servers||[];
  const unreviewed=servers.filter((item)=>item.trust_level==="unreviewed"&&item.status!=="revoked");
  const tools=mcp?.tools||[];
  const controlsData=[
    {label:"Authenticated application",status:operations?operations.application.status:"unavailable",detail:operations?operations.application.name:"Owner-authenticated application diagnostics unavailable",view:"admin"},
    {label:"D1 database",status:operations?operations.database.status:"unavailable",detail:operations?"Authenticated database connectivity":"Database diagnostics unavailable",view:"admin"},
    {label:"Workspace integrity",status:operations?operations.integrity.status:"unavailable",detail:operations?operations.integrity.ownership_violations+" ownership violations · "+operations.integrity.hierarchy_cycles+" hierarchy cycles":"Integrity diagnostics unavailable",view:"admin"},
    {label:"Provider account access",status:connectionsResult.status==="rejected"?"unavailable":providerIssues.length?"attention":"healthy",detail:connectionsResult.status==="rejected"?"Provider connection data unavailable":connections.length+" accounts · "+providerIssues.length+" needing attention",view:"integrations"},
    {label:"MCP trust review",status:mcpResult.status==="rejected"?"unavailable":unreviewed.length?"attention":"healthy",detail:mcpResult.status==="rejected"?"MCP registry unavailable":unreviewed.length+" unreviewed server(s) · "+tools.length+" registered tool metadata record(s); remote execution remains disabled",view:"mcp"},
    {label:"Approval governance",status:approvalsResult.status==="rejected"?"unavailable":pending.length?"attention":"healthy",detail:approvalsResult.status==="rejected"?"Approval queue unavailable":pending.length+" pending owner decision(s)",view:"approvals"},
    {label:"Monitoring posture",status:monitoring?monitoring.status:"unavailable",detail:monitoring?(monitoring.issues||[]).length+" active health signal(s)":"Monitoring overview unavailable",view:"monitoring"},
    {label:"Workspace membership",status:adminResult.status==="rejected"?"unavailable":(admin?.members||[]).length?"configured":"attention",detail:adminResult.status==="rejected"?"Membership and role data unavailable":(admin?.members||[]).length+" membership record(s) · "+(admin?.roles||[]).length+" permission definition(s)",view:"admin"}
  ];
  const healthy=controlsData.filter((item)=>["healthy","operational","configured"].includes(item.status)).length;
  const attention=controlsData.filter((item)=>item.status==="attention"||item.status==="degraded").length;
  const unavailable=controlsData.filter((item)=>item.status==="unavailable"||item.status==="unknown").length;
  $("#security-summary").innerHTML=[
    ["CONTROL AREAS",controlsData.length],
    ["HEALTHY / CONFIGURED",healthy],
    ["NEED ATTENTION",attention],
    ["UNAVAILABLE",unavailable]
  ].map(([label,value])=>'<div class="integration-summary-card"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(value)+'</strong></div>').join("");
  controls.innerHTML=controlsData.map((item)=>'<article class="security-control-card"><div><strong>'+escapeHtml(item.label)+'</strong><small>'+escapeHtml(item.detail)+'</small></div><span class="security-state '+(["healthy","operational","configured"].includes(item.status)?"good":item.status==="unavailable"||item.status==="unknown"?"unknown":"attention")+'">'+escapeHtml(String(item.status).replaceAll("_"," ").toUpperCase())+'</span><button class="mini-button" type="button" data-security-view="'+escapeHtml(item.view)+'" aria-label="Open '+escapeHtml(item.label)+' details">↗</button></article>').join("");
  const governanceActions=[];
  if(pending.length)governanceActions.push({view:"approvals",title:pending.length+" pending approval request(s)",detail:"Review action, target, risk, and environment before deciding."});
  if(providerIssues.length)governanceActions.push({view:"integrations",title:providerIssues.length+" provider account(s) need attention",detail:"Review connection status and verify the selected account."});
  if(unreviewed.length)governanceActions.push({view:"mcp",title:unreviewed.length+" MCP server(s) need trust review",detail:"Review server identity and declared tool metadata. Remote execution is not enabled."});
  if(monitoring&&monitoring.status!=="healthy")governanceActions.push({view:"monitoring",title:"Monitoring requires attention",detail:(monitoring.issues||[]).length+" health signal(s) need review."});
  actions.innerHTML=governanceActions.length?governanceActions.map((item)=>'<button class="command-action" type="button" data-security-view="'+escapeHtml(item.view)+'"><span class="command-action-copy"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail)+'</small></span><span class="command-action-arrow" aria-hidden="true">↗</span></button>').join(""):'<div class="command-clear"><span class="command-clear-mark">✓</span><div><strong>No pending governance actions detected</strong><p>Available approval, provider, MCP trust, and monitoring checks returned no current action items.</p></div></div>';
  const activityRows=[];
  if(auditResult.status==="fulfilled")for(const item of auditResult.value.events||[])activityRows.push({title:item.action||"Integration event",detail:[item.provider_key,item.target_type,item.target_id,item.result].filter(Boolean).join(" · "),created_at:item.created_at,kind:"AUDIT"});
  if(approvalEventsResult.status==="fulfilled")for(const item of approvalEventsResult.value.events||[]){const detail=item.details||{};activityRows.push({title:detail.action||item.event_type||"Approval event",detail:["Approval",detail.target_type,detail.target_id,item.event_type].filter(Boolean).join(" · "),created_at:item.created_at,kind:"APPROVAL"});}
  activityRows.sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0));
  activity.innerHTML=activityRows.length?activityRows.slice(0,8).map((item)=>'<div class="command-activity-row"><span class="command-activity-dot"></span><div><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(item.detail||item.created_at||"Security event")+'</small></div><span class="command-activity-kind">'+escapeHtml(item.kind)+'</span></div>').join(""):'<div class="command-empty">No security audit events have been recorded yet.</div>';
  const securityIncidents = securityIncidentsResult.status === "fulfilled" ? securityIncidentsResult.value.incidents || [] : [];
  const incidentsContainer = $("#security-incidents");
  const activeSecurityMembers = (admin?.members || []).filter((member) => member.status === "active");
  if (incidentsContainer) incidentsContainer.innerHTML = securityIncidents.length ? securityIncidents.map((incident) => {
    const memberOptions = '<option value="">Unassigned</option>' + activeSecurityMembers.map((member) =>
      '<option value="'+escapeHtml(member.subject_id)+'" '+(member.subject_id === incident.assigned_to_subject ? "selected" : "")+'>'+escapeHtml(member.subject_id+' · '+member.role)+'</option>'
    ).join("");
    return '<article class="security-control-card"><div><strong>'+escapeHtml(incident.summary)+'</strong><small>'+escapeHtml([incident.status.toUpperCase(),incident.severity.toUpperCase(),incident.occurrence_count+" events",incident.issue_code].join(" · "))+'</small><small>Assigned: '+escapeHtml(incident.assigned_to_subject || "Unassigned")+' · Last seen: '+escapeHtml(incident.last_seen_at)+'</small><div class="security-incident-response-controls"><select data-security-assignee data-incident-id="'+escapeHtml(incident.id)+'" aria-label="Assign security incident">'+memberOptions+'</select><button class="mini-button" type="button" data-security-assign data-incident-id="'+escapeHtml(incident.id)+'">Assign</button><input type="text" maxlength="2000" data-security-note-input data-incident-id="'+escapeHtml(incident.id)+'" aria-label="Investigation note" placeholder="Add investigation note"><button class="mini-button" type="button" data-security-add-note data-incident-id="'+escapeHtml(incident.id)+'">Add note</button></div></div><span class="security-state '+(incident.severity === "critical" ? "attention" : "unknown")+'">'+escapeHtml(incident.status.toUpperCase())+'</span><div class="security-incident-actions">'+(incident.status === "open" ? '<button class="mini-button" type="button" data-security-incident-status="acknowledged" data-incident-id="'+escapeHtml(incident.id)+'">Acknowledge</button>' : '')+(incident.status !== "resolved" ? '<button class="mini-button" type="button" data-security-incident-status="resolved" data-incident-id="'+escapeHtml(incident.id)+'">Resolve</button>' : '')+'<button class="mini-button" type="button" data-security-incident-history data-incident-id="'+escapeHtml(incident.id)+'">History</button></div><div id="security-incident-history-'+escapeHtml(incident.id)+'" class="command-recent-activity" hidden></div></article>';
  }).join("") : '<div class="command-empty">No security incidents have been opened from correlated audit events.</div>';
  const failures=[operationsResult,adminResult,approvalsResult,connectionsResult,mcpResult,monitoringResult,auditResult,approvalEventsResult,securityIncidentsResult].filter((item)=>item.status==="rejected").length;
  notice.textContent=failures?failures+" security data source(s) unavailable. This is a partial view, not a security certification.":"Read-only security overview refreshed. This view is operational visibility, not an independent security certification.";
};
const filterSecurity = () => {
  const query=state.query.trim().toLowerCase();
  for(const selector of ["#security-controls","#security-actions","#security-activity"]){
    for(const item of $(selector).children)item.hidden=Boolean(query)&&!item.textContent.toLowerCase().includes(query);
  }
};
const filterAdmin = () => {
  const query = state.query.trim().toLowerCase();
  for (const selector of ["#admin-roles","#admin-members","#admin-events"]) {
    for (const item of $(selector).children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  }
};
const filterMCP = () => {
  const query = state.query.trim().toLowerCase();
  for (const selector of ["#mcp-servers","#mcp-tools","#mcp-events"]) {
    for (const item of $(selector).children) item.hidden = Boolean(query) && !item.textContent.toLowerCase().includes(query);
  }
};
const setView = (view) => {
  state.view = view;
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $("#mobile-more-toggle").classList.toggle("active", !["all", "favorites", "recent", "integrations", "approvals"].includes(view));
  const organization = view === "organization";
  const github = view === "github";
  const integrations = view === "integrations";
  const approvals = view === "approvals";
  const notifications = view === "notifications";
  const tasks = view === "tasks";
  const workforce = view === "workforce";
  const orchestrator = view === "orchestrator";
  const analytics = view === "analytics";
  const monitoring = view === "monitoring";
  const emergency = view === "emergency";
  const knowledge = view === "knowledge";
  const centralAgent = view === "central-agent";
  const aiOffices = view === "ai-offices";
  const messenger = view === "messenger";
  const automation = view === "automation";
  const aiProviders = view === "ai-providers";
  const mcp = view === "mcp";
  const admin = view === "admin";
  const security = view === "security";
  const portfolioView = ["all", "favorites", "recent"].includes(view);
  $(".hero").hidden = !portfolioView;
  $("#command-center").hidden = !portfolioView;
  $(".overview").hidden = !portfolioView;
  $(".operations-section").hidden = !portfolioView;
  $(".projects-section").hidden = !portfolioView;
  $("#organization-section").hidden = !organization;
  $("#github-section").hidden = !github;
  $("#integrations-section").hidden = !integrations;
  $("#approvals-section").hidden = !approvals;
  $("#notifications-section").hidden = !notifications;
  $("#task-section").hidden = !tasks;
  $("#workforce-section").hidden = !workforce;
  $("#orchestrator-section").hidden = !orchestrator;
  $("#analytics-section").hidden = !analytics;
  $("#monitoring-section").hidden = !monitoring;
  $("#emergency-section").hidden = !emergency;
  $("#knowledge-section").hidden = !knowledge;
  $("#central-agent-section").hidden = !centralAgent;
  $("#ai-offices-section").hidden = !aiOffices;
  $("#messenger-section").hidden = !messenger;
  $("#automation-section").hidden = !automation;
  $("#ai-providers-section").hidden = !aiProviders;
  $("#mcp-section").hidden = !mcp;
  $("#admin-section").hidden = !admin;
  $("#security-section").hidden = !security;
  $("#add-project").hidden = organization || github || integrations || approvals || notifications || tasks || workforce || orchestrator || analytics || monitoring || emergency || knowledge || centralAgent || aiOffices || messenger || automation || aiProviders || mcp || admin || security;
  $("#add-task").hidden = !tasks;
  $("#add-agent").hidden = !workforce;
  $("#add-orchestration-plan").hidden = !orchestrator;
  $("#add-knowledge").hidden = !knowledge;
  $("#add-central-agent-intake").hidden = !centralAgent;
  $("#add-ai-office").hidden = !aiOffices;
  $("#add-conversation").hidden = !messenger;
  $("#add-automation").hidden = !automation;
  $("#add-ai-provider").hidden = !aiProviders;
  $("#add-mcp-server").hidden = !mcp;
  if (organization) { loadOrganization(); return; }
  if (github) { loadGitHubWorkspace(); loadTechDebt(); return; }
  if (integrations) { loadIntegrations(); return; }
  if (approvals) { loadApprovals(); return; }
  if (notifications) { loadNotifications(); return; }
  if (tasks) { loadTasks(); return; }
  if (workforce) { loadWorkforce(); return; }
  if (orchestrator) { loadOrchestrator(); return; }
  if (analytics) { loadAnalytics(); return; }
  if (monitoring) { loadMonitoring(); return; }
  if (emergency) { loadEmergencyOperations(); return; }
  if (knowledge) { loadKnowledge(); return; }
  if (centralAgent) { loadCentralAgent(); return; }
  if (aiOffices) { loadAIOffices(); return; }
  if (messenger) { loadMessenger(); return; }
  if (automation) { loadAutomation(); return; }
  if (aiProviders) { loadAIProviders(); return; }
  if (mcp) { loadMCPRegistry(); return; }
  if (admin) { loadAdmin(); return; }
  if (security) { loadSecurity(); return; }
  render();
  if (portfolioView) loadCommandOverview();
};
window.__xuqNavigateView = setView;
const render = () => {
  updateOverview();
  const q = state.query.trim().toLowerCase();
  const projectById = new Map(state.projects.map((item) => [item.id, item]));
  const childrenByParent = new Map();
  for (const project of state.projects) {
    const key = project.parent_id || null;
    const items = childrenByParent.get(key) || [];
    items.push(project);
    childrenByParent.set(key, items);
  }
  for (const items of childrenByParent.values()) items.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  const matches = new Set();
  for (const project of state.projects) {
    const workspaceAllowed = (!state.kind || project.kind === state.kind) && (!state.status || (project.status || "active") === state.status);
    const projectMatch = workspaceAllowed && (!q || [project.name, project.description, project.notes, project.kind, project.status].join(" ").toLowerCase().includes(q));
    const matchingShortcuts = workspaceAllowed && (project.shortcuts || []).some((item) => {
      if (state.view === "favorites" && !item.favorite) return false;
      if (state.view === "recent" && !state.recent.includes(item.id)) return false;
      if (state.category && item.category !== state.category) return false;
      if (state.environment && (item.environment || "other") !== state.environment) return false;
      return !q || [item.title, item.url, item.category, item.environment, item.provider, item.description].join(" ").toLowerCase().includes(q);
    });
    if (state.view === "all" ? (projectMatch || matchingShortcuts) : matchingShortcuts) matches.add(project.id);
  }
  const included = new Set(matches);
  for (const id of matches) {
    let parentId = projectById.get(id)?.parent_id;
    const visited = new Set([id]);
    while (parentId && projectById.has(parentId) && !visited.has(parentId)) {
      included.add(parentId);
      visited.add(parentId);
      parentId = projectById.get(parentId)?.parent_id || null;
    }
  }

  $("#section-title").textContent = ({all:"All projects",favorites:"Favorites",recent:"Recently opened"})[state.view];
  $("#section-subtitle").textContent = ({all:"A structured view of everything you are building.",favorites:"The destinations you have marked as important.",recent:"Pick up where you left off."})[state.view];
  const pinned = state.projects.flatMap((project) => (project.shortcuts || []).filter((shortcut) => shortcut.favorite).map((shortcut) => ({...shortcut, projectName:project.name}))).slice(0,6);
  const pinnedLinks = pinned.map((shortcut) => {
    const href = safeHttpUrl(shortcut.url);
    return href ? '<a class="quick-link" href="'+escapeHtml(href)+'" target="_blank" rel="noopener noreferrer" title="'+escapeHtml(shortcut.projectName)+'">'+escapeHtml(shortcut.title)+'</a>' : "";
  }).filter(Boolean).join("");
  $("#quick-links").innerHTML = pinnedLinks || '<span class="quick-empty">Mark a shortcut as a favorite to pin it here.</span>';
  if (!included.size) { grid.innerHTML = '<div class="empty">No matching projects or shortcuts yet.<br>Add a project, save a favorite, or adjust your search.</div>'; return; }

  const renderNode = (project, depth = 0) => {
    const collapsed = Boolean(state.collapsed[project.id]);
    const workspaceAllowed = (!state.kind || project.kind === state.kind) && (!state.status || (project.status || "active") === state.status);
    const children = (childrenByParent.get(project.id) || []).filter((child) => included.has(child.id));
    const shortcuts = (project.shortcuts || []).filter((item) => {
      if (!workspaceAllowed) return false;
      if (state.view === "favorites" && !item.favorite) return false;
      if (state.view === "recent" && !state.recent.includes(item.id)) return false;
      if (state.category && item.category !== state.category) return false;
      if (state.environment && (item.environment || "other") !== state.environment) return false;
      return !q || [item.title,item.url,item.category,item.environment,item.provider,item.description].join(" ").toLowerCase().includes(q);
    }).map((s) => {
      const href = safeHttpUrl(s.url);
      if (!href) return "";
      return '<div class="shortcut" data-shortcut="'+escapeHtml(s.id)+'"><a class="shortcut-main" href="'+escapeHtml(href)+'" target="_blank" rel="noopener noreferrer"><span class="shortcut-title">'+escapeHtml(s.title)+'</span><span class="shortcut-meta">'+escapeHtml(s.category)+' · '+escapeHtml(s.environment || "other")+(s.provider?" · "+escapeHtml(s.provider):"")+' · '+escapeHtml(s.description || new URL(href).hostname)+'</span></a><button class="mini-button shortcut-star '+(s.favorite?"on":"")+'" aria-label="'+(s.favorite?"Remove from favorites":"Add to favorites")+'" title="Favorite">'+(s.favorite?"★":"☆")+'</button><button class="mini-button move-shortcut-up" aria-label="Move shortcut up" title="Move up">↑</button><button class="mini-button move-shortcut-down" aria-label="Move shortcut down" title="Move down">↓</button><button class="mini-button edit-shortcut" aria-label="Edit shortcut" title="Edit">✎</button><button class="shortcut-delete" aria-label="Delete shortcut" title="Delete">×</button></div>';
    }).filter(Boolean).join("");
    const parent = project.parent_id ? projectById.get(project.parent_id) : null;
    const card = '<article class="project-card" data-project="'+escapeHtml(project.id)+'" data-depth="'+depth+'" style="--tree-depth:'+depth+'"><div class="project-head"><div class="project-icon">'+escapeHtml(project.icon || "◇")+'</div><div class="project-info"><div class="project-labels"><span class="project-kind">'+escapeHtml(({business:"BUSINESS",project:"PROJECT",system:"SYSTEM"})[project.kind] || "PROJECT")+'</span><span class="project-status status-'+escapeHtml(project.status || "active")+'">'+escapeHtml(project.status || "active")+'</span>'+(parent?'<span class="project-parent">↳ '+escapeHtml(parent.name)+'</span>':'')+(children.length?'<span class="project-parent">'+children.length+' sub-workspaces</span>':'')+'</div><h3>'+escapeHtml(project.name)+'</h3><p>'+escapeHtml(project.description)+'</p></div><div class="card-actions">'+(children.length?'<button class="mini-button collapse-project" title="Expand or collapse descendants" aria-label="'+(collapsed?"Expand":"Collapse")+' child workspaces" aria-expanded="'+(!collapsed)+'">'+(collapsed?"＋":"−")+'</button>':'')+'<button class="mini-button move-project-up" title="Move project up" aria-label="Move project up">↑</button><button class="mini-button move-project-down" title="Move project down" aria-label="Move project down">↓</button><button class="mini-button edit-project" title="Edit project" aria-label="Edit '+escapeHtml(project.name)+'">✎</button><button class="mini-button delete-project" title="Delete project" aria-label="Delete project">×</button></div></div>'+(collapsed?'':'<div class="project-body">'+(project.notes?'<p class="project-note">'+escapeHtml(project.notes)+'</p>':'')+'<div class="shortcut-list">'+shortcuts+'</div><button class="add-shortcut">＋ Add shortcut</button></div>')+'</article>';
    const nested = !collapsed && children.length ? '<div class="project-children" role="group">'+children.map((child) => renderNode(child, depth + 1)).join("")+'</div>' : '';
    return '<div class="project-tree-node">'+card+nested+'</div>';
  };
  const roots = state.projects.filter((project) => included.has(project.id) && (!project.parent_id || !included.has(project.parent_id)));
  grid.innerHTML = roots.map((project) => renderNode(project)).join("");
};
window.__xuqLoadView = (view) => {
  const loaders = {
    organization: loadOrganization, github: loadGitHubWorkspace, integrations: loadIntegrations,
    approvals: loadApprovals, notifications: loadNotifications, tasks: loadTasks, workforce: loadWorkforce, orchestrator: loadOrchestrator,
    analytics: loadAnalytics, monitoring: loadMonitoring, emergency: loadEmergencyOperations, knowledge: loadKnowledge,
    "central-agent": loadCentralAgent, "ai-offices": loadAIOffices, messenger: loadMessenger,
    automation: loadAutomation, "ai-providers": loadAIProviders, mcp: loadMCPRegistry,
    admin: loadAdmin, security: loadSecurity
  };
  if (loaders[view]) return loaders[view]();
  if (["all", "favorites", "recent"].includes(view)) return load();
  throw new Error("workspace_view_unavailable");
};
const reorder = async (items, currentId, direction, endpoint) => {
  const ordered = [...items].sort((a,b)=>a.sort_order-b.sort_order);
  const index = ordered.findIndex((item)=>item.id===currentId), targetIndex=index+direction;
  if (index<0 || targetIndex<0 || targetIndex>=ordered.length) return;
  const [moving] = ordered.splice(index,1);
  ordered.splice(targetIndex,0,moving);
  await Promise.all(ordered.map((item,order)=>api(endpoint(item.id),{method:"PATCH",body:JSON.stringify({sort_order:order})})));
  await load();
};
$("#search").addEventListener("input", (event) => { state.query = event.target.value.trim().startsWith(">") || isNaturalLanguageCommandIntent(event.target.value) ? "" : event.target.value; renderGlobalSearch(event.target.value); if (state.view === "integrations") filterIntegrations(); else if (state.view === "approvals") filterApprovals(); else if (state.view === "tasks") renderTasks(); else if (state.view === "workforce") filterWorkforce(); else if (state.view === "orchestrator") filterOrchestrator(); else if (state.view === "analytics") filterAnalytics(); else if (state.view === "monitoring") filterMonitoring(); else if (state.view === "knowledge") renderKnowledge(); else if (state.view === "central-agent") loadCentralAgent(); else if (state.view === "ai-offices") filterAIOffices(); else if (state.view === "messenger") filterMessenger(); else if (state.view === "automation") filterAutomation(); else if (state.view === "ai-providers") filterAIProviders(); else if (state.view === "mcp") filterMCP(); else if (state.view === "admin") filterAdmin(); else if (state.view === "security") filterSecurity(); else render(); });
$("#category-filter").addEventListener("change", (event) => { state.category = event.target.value; render(); });
$("#environment-filter").addEventListener("change", (event) => { state.environment = event.target.value; render(); });
$("#refresh-operations").addEventListener("click", loadOperations);
$("#refresh-integrations").addEventListener("click", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-inventory-search").addEventListener("change", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-provider-filter").addEventListener("change", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-status-filter").addEventListener("change", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-lifecycle-filter").addEventListener("change", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-environment-filter").addEventListener("change", () => { state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); });
$("#resource-inventory-search").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); state._resourceRows = null; state.resourceOffset = 0; loadIntegrations(); } });
$("#refresh-approvals").addEventListener("click", loadApprovals);
$("#refresh-tasks").addEventListener("click", loadTasks);
$("#refresh-workforce").addEventListener("click", loadWorkforce);
$("#refresh-central-agent").addEventListener("click", loadCentralAgent);
$("#refresh-ai-offices").addEventListener("click", loadAIOffices);
$("#refresh-messenger").addEventListener("click", loadMessenger);
$("#refresh-automation").addEventListener("click", loadAutomation);
$("#refresh-ai-providers").addEventListener("click", loadAIProviders);
for (const selector of ["#ai-model-search", "#ai-model-provider-filter", "#ai-model-capability-filter"]) {
  $(selector).addEventListener("input", filterAIProviders);
  $(selector).addEventListener("change", filterAIProviders);
}
$("#refresh-mcp").addEventListener("click", loadMCPRegistry);
$("#load-organization-context").addEventListener("click", loadOrganizationTenantContext);
$("#organization-bootstrap-button").addEventListener("click", async () => {
  const button = $("#organization-bootstrap-button");
  const notice = $("#organization-bootstrap-notice");
  if (!window.confirm("Initialize the single private XûQ Central Command Center workspace for the currently signed-in identity? This action can happen only once.")) return;
  button.disabled = true;
  notice.textContent = "Requesting one-time workspace initialization…";
  try {
    await api("/api/organization/bootstrap", { method: "POST", body: JSON.stringify({ confirm: "initialize-xuq-workspace" }) });
    notice.textContent = "Workspace initialized. Reloading organization membership and audit details…";
    await loadOrganization();
  } catch (error) {
    notice.textContent = error.message + " Initialization was not confirmed. Verify owner configuration and migration status before retrying.";
  } finally { button.disabled = false; }
});
$("#organization-context-select").addEventListener("change", (event) => activateOrganizationContext(event.target.value));
$("#load-organization-invitations").addEventListener("click", loadOrganizationInvitations);
$("#load-organization-members").addEventListener("click", loadOrganizationMembers);
$("#organization-tenant-members").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-save-organization-member]");
  if (!button) return;
  const row = button.closest("[data-organization-member]");
  const organizationId = $("#organization-id").value.trim();
  if (!row || organizationId.length < 16 || organizationId.length > 80) return;
  const nextRole = row.querySelector("[data-organization-member-role]").value;
  const nextStatus = row.querySelector("[data-organization-member-status]").value;
  if (nextStatus === "revoked" && !window.confirm("Revoke this organization membership? This cannot be silently reactivated.")) return;
  button.disabled = true;
  try {
    await api("/api/organizations/" + encodeURIComponent(organizationId) + "/members", {
      method: "PATCH",
      body: JSON.stringify({
        subject_id: row.dataset.organizationMember,
        role: nextRole,
        status: nextStatus
      })
    });
    $("#organization-notice").textContent = "Organization membership updated and audit event recorded.";
    await loadOrganizationMembers();
  } catch (error) {
    $("#organization-notice").textContent = error.message + " The server enforces organization roles and last-owner protection.";
  } finally { button.disabled = false; }
});
$("#organization-invitation-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const organizationId = $("#organization-id").value.trim();
  if (organizationId.length < 16 || organizationId.length > 80) {
    $("#organization-invitations").textContent = "Select an active organization above before loading invitations.";
    return;
  }
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form).entries());
    const result = await api("/api/organizations/"+encodeURIComponent(organizationId)+"/invitations", {
      method: "POST",
      body: JSON.stringify({ email: data.email, role: data.role, expires_in_hours: Number(data.expires_in_hours) })
    });
    $("#organization-invitation-token").hidden = false;
    $("#organization-invitation-token").textContent = "One-time invitation token — copy and deliver securely now: " + result.invitation.token;
    form.elements.email.value = "";
    await loadOrganizationInvitations();
    await loadOrganizationMembers();
  } catch (error) {
    $("#organization-invitations").textContent = error.message;
  } finally { button.disabled = false; }
});
$("#organization-invitations").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-revoke-organization-invitation]");
  if (!button) return;
  const organizationId = $("#organization-id").value.trim();
  button.disabled = true;
  try {
    await api("/api/organizations/"+encodeURIComponent(organizationId)+"/invitations/"+encodeURIComponent(button.dataset.revokeOrganizationInvitation), {
      method: "DELETE", body: JSON.stringify({})
    });
    await loadOrganizationInvitations();
  } catch (error) {
    $("#organization-invitations").textContent = error.message;
  } finally { button.disabled = false; }
});
$("#organization-invitation-accept-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form).entries());
    const result = await api("/api/organization-invitations/accept", {
      method: "POST", body: JSON.stringify({ token: data.token })
    });
    $("#organization-invitation-accept-notice").textContent = "Invitation accepted. Organization role: " + result.membership.role + ".";
    form.reset();
    await loadOrganization();
  } catch (error) {
    $("#organization-invitation-accept-notice").textContent = error.message;
  } finally { button.disabled = false; }
});
$("#notifications-button").addEventListener("click", () => setView("notifications"));
$("#refresh-notifications").addEventListener("click", () => { void loadNotifications(); });
$("#mark-all-notifications-read").addEventListener("click", async () => {
  const button = $("#mark-all-notifications-read");
  button.disabled = true;
  try {
    await api("/api/notifications/read-all", { method: "POST", body: JSON.stringify({}) });
    await loadNotifications();
  } catch (error) {
    $("#notifications-notice").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
$("#notifications-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-notification-read]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/notifications/"+encodeURIComponent(button.dataset.notificationRead)+"/read", { method: "POST", body: JSON.stringify({}) });
    await loadNotifications();
  } catch (error) {
    $("#notifications-notice").textContent = error.message;
    button.disabled = false;
  }
});
$("#refresh-admin").addEventListener("click", loadAdmin);
$("#export-audit-events").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await fetch("/api/audit-events/export?limit=5000", {
      credentials: "same-origin",
      headers: { accept: "text/csv" }
    });
    if (!response.ok) throw new Error("Audit export failed with HTTP " + response.status);
    const blob = await response.blob();
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = "xuq-security-audit-export.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    $("#security-notice").textContent = "Owner-scoped audit CSV export prepared. Sensitive metadata fields are excluded.";
  } catch (error) {
    $("#security-notice").textContent = "Audit export unavailable: " + error.message;
  } finally {
    button.disabled = false;
  }
});
$("#refresh-security").addEventListener("click", loadSecurity);
$("#refresh-security-correlation").addEventListener("click", loadSecurity);
$("#security-correlated-events").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-security-create-incident]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/security/incidents", { method: "POST", body: JSON.stringify({
      action: button.dataset.action, target_type: button.dataset.targetType,
      target_id: button.dataset.targetId || null, provider_key: button.dataset.providerKey || null,
      result: button.dataset.result,
      window_hours: Number($("#security-correlation-window").value || 24),
      minimum_events: Number($("#security-correlation-minimum").value || 3)
    }) });
    await loadSecurity();
  } catch (error) {
    showNotice("security-notice", error.message, "error");
    button.disabled = false;
  }
});
$("#security-incidents").addEventListener("click", async (event) => {
  const assignButton = event.target.closest("[data-security-assign]");
  const noteButton = event.target.closest("[data-security-add-note]");
  const historyButton = event.target.closest("[data-security-incident-history]");
  if (assignButton) {
    const id = assignButton.dataset.incidentId;
    const select = $("#security-incidents [data-security-assignee][data-incident-id=\""+id+"\"]");
    assignButton.disabled = true;
    try {
      await api("/api/security/incidents/" + encodeURIComponent(id) + "/assign", {
        method: "POST", body: JSON.stringify({ assigned_to_subject: select?.value || null })
      });
      await loadSecurity();
    } catch (error) {
      showNotice("security-notice", error.message, "error");
      assignButton.disabled = false;
    }
    return;
  }
  if (noteButton) {
    const id = noteButton.dataset.incidentId;
    const input = $("#security-incidents [data-security-note-input][data-incident-id=\""+id+"\"]");
    noteButton.disabled = true;
    try {
      await api("/api/security/incidents/" + encodeURIComponent(id) + "/notes", {
        method: "POST", body: JSON.stringify({ note: input?.value || "" })
      });
      await loadSecurity();
    } catch (error) {
      showNotice("security-notice", error.message, "error");
      noteButton.disabled = false;
    }
    return;
  }
  if (historyButton) {
    const id = historyButton.dataset.incidentId;
    const container = $("#security-incident-history-" + id);
    historyButton.disabled = true;
    try {
      const response = await api("/api/security/incidents/" + encodeURIComponent(id) + "/events");
      container.hidden = false;
      container.innerHTML = (response.events || []).map((item) => '<div class="command-activity-row"><div><strong>'+escapeHtml(item.event_type)+'</strong><small>'+escapeHtml(item.details?.note || JSON.stringify(item.details || {}))+'</small><small>'+escapeHtml(item.actor_id || "")+' · '+escapeHtml(item.created_at || "")+'</small></div></div>').join("") || '<div class="command-empty">No response history recorded.</div>';
    } catch (error) {
      showNotice("security-notice", error.message, "error");
    } finally {
      historyButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest("[data-security-incident-status]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/security/incidents/" + encodeURIComponent(button.dataset.incidentId), {
      method: "PATCH", body: JSON.stringify({ status: button.dataset.securityIncidentStatus })
    });
    await loadSecurity();
  } catch (error) {
    showNotice("security-notice", error.message, "error");
    button.disabled = false;
  }
});
$("#refresh-knowledge").addEventListener("click", loadKnowledge);
$("#knowledge-index-maintain").addEventListener("click", maintainKnowledgeIndex);
$("#knowledge-status-filter").addEventListener("change", loadKnowledge);
$("#task-status-filter").addEventListener("change", renderTasks);
for (const selector of ["#task-priority-filter", "#task-due-filter", "#task-assignment-filter", "#task-workspace-filter"]) $(selector).addEventListener("change", renderTasks);
$("#new-approval-request").addEventListener("click", () => { $("#approval-request-form").reset(); approvalDialog.showModal(); });
$("#approval-request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload=Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    await api("/api/approvals",{method:"POST",body:JSON.stringify(payload)});
    approvalDialog.close();
    $("#approvals-notice").textContent="Approval request created. No action has been executed.";
    await loadApprovals();
  } catch(error) { $("#approvals-notice").textContent=error.message; }
});
$("#approval-list").addEventListener("click", async (event) => {
  const button=event.target.closest("[data-approval-decision]");
  if (!button) return;
  const decision=button.dataset.approvalDecision;
  const action=button.closest(".integration-row")?.querySelector("strong")?.textContent||"this action";
  if (!confirm((decision==="approved"?"Approve ":"Reject ")+action+"? Approval does not execute the action.")) return;
  button.disabled=true;
  try {
    await api("/api/approvals/"+encodeURIComponent(button.dataset.approvalId)+"/decision",{method:"POST",body:JSON.stringify({decision})});
    $("#approvals-notice").textContent="Approval request "+decision+". No action was executed.";
    await loadApprovals();
  } catch(error) { $("#approvals-notice").textContent=error.message; }
  finally { button.disabled=false; }
});

$("#provider-catalog").addEventListener("click", async (event) => {
  const button=event.target.closest("[data-connect-provider]");
  if (!button) return;
  if (button.dataset.connectProvider === "github") {
    button.disabled = true;
    try {
      const result = await api("/api/github/installations/start", {
        method: "POST", body: JSON.stringify({}),
        headers: await approvalHeadersFor("provider.connection.install", "provider_catalog", "github")
      });
      window.location.assign(result.installation_url);
    } catch (error) {
      showNotice(error.message);
      button.disabled = false;
    }
    return;
  }
  if (!["cloudflare", "supabase", "vercel"].includes(button.dataset.connectProvider)) return;
  state.pendingProviderKey=button.dataset.connectProvider;
  button.disabled=true;
  try {
    const approval = await approvalHeadersFor(
      "provider.connection.create",
      "provider_catalog",
      state.pendingProviderKey,
      { createIfMissing: true, providerKey: state.pendingProviderKey }
    );
    if (!approval) {
      const providerLabel = state.pendingProviderKey === "cloudflare" ? "Cloudflare" :
        state.pendingProviderKey === "supabase" ? "Supabase" : "Vercel";
      showNotice("A matching " + providerLabel + " connection approval request is ready in Approval Center. Approve it, then tap Connect " + providerLabel + " again. No provider token has been requested, sent, or stored.");
      document.querySelector('[data-view="approvals"]')?.click();
      return;
    }
  } catch (error) {
    showNotice(error.message);
    return;
  } finally {
    button.disabled=false;
  }
  $("#cloudflare-connect-form").reset();
  $("#cloudflare-account-field").hidden=true;
  $("#cloudflare-connect-submit").disabled=true;
  $("#cloudflare-connect-status").textContent="Enter a provider access token, then verify it to load accessible accounts.";
  state.pendingProviderToken="";
  const providerName=state.pendingProviderKey==="supabase"?"Supabase":state.pendingProviderKey==="vercel"?"Vercel":"Cloudflare";
  $("#provider-connect-title").textContent="Connect "+providerName;
  $("#provider-token-label").textContent=providerName+(providerName==="Supabase"?" personal access token":providerName==="Vercel"?" access token":" API token");
  $("#provider-account-label").textContent=providerName==="Supabase"?"Supabase organization":providerName==="Vercel"?"Vercel personal account or team":"Cloudflare account";
  $("#cloudflare-api-token").placeholder="Paste your "+providerName+" access token";
  $("#cloudflare-connect-intro").textContent="Your token is sent directly to the protected Worker, verified with "+providerName+", then encrypted server-side. It is not saved in browser storage.";
  $("#cloudflare-connect-status").textContent="Enter a "+providerName+" token, then verify it to load accessible organizations or accounts.";
  providerDialog.showModal();
});
$("#cloudflare-api-token").addEventListener("input", () => {
  state.pendingProviderToken="";
  $("#cloudflare-connect-submit").disabled=true;
  $("#cloudflare-account-field").hidden=true;
});
$("#cloudflare-verify-token").addEventListener("click", async () => {
  const token=$("#cloudflare-api-token").value.trim();
  const status=$("#cloudflare-connect-status");
  const verifyButton=$("#cloudflare-verify-token");
  verifyButton.disabled=true;
  status.textContent="Verifying token and loading accessible accounts…";
  try {
    const result=await api("/api/provider-connections/verify",{method:"POST",body:JSON.stringify({provider_key:state.pendingProviderKey,token})});
    if (!result.accounts?.length) throw new Error("This token has no accessible "+(state.pendingProviderKey==="supabase"?"Supabase organizations.":state.pendingProviderKey==="vercel"?"Vercel accounts and teams.":"Cloudflare accounts."));
    state.pendingProviderToken=token;
    $("#cloudflare-account").innerHTML=result.accounts.map((account)=>'<option value="'+escapeHtml(account.id)+'">'+escapeHtml(account.name)+' · '+escapeHtml(account.id)+'</option>').join("");
    $("#cloudflare-account-field").hidden=false;
    $("#cloudflare-connect-submit").disabled=false;
    status.textContent="Token verified. Choose the "+(state.pendingProviderKey==="supabase"?"organization":state.pendingProviderKey==="vercel"?"account or team":"account")+" to connect. The token is held only in this page's memory until you connect or close this dialog.";
  } catch(error) {
    state.pendingProviderToken="";
    $("#cloudflare-account-field").hidden=true;
    $("#cloudflare-connect-submit").disabled=true;
    status.textContent=error.message;
  } finally { verifyButton.disabled=false; }
});
$("#cloudflare-connect-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.pendingProviderToken) return;
  const submit=$("#cloudflare-connect-submit");
  submit.disabled=true;
  $("#cloudflare-connect-status").textContent="Saving encrypted provider credentials…";
  try {
    await api("/api/provider-connections",{method:"POST",body:JSON.stringify({provider_key:state.pendingProviderKey,token:state.pendingProviderToken,external_account_id:$("#cloudflare-account").value}),headers:await approvalHeadersFor("provider.connection.create","provider_catalog",state.pendingProviderKey)});
    state.pendingProviderToken="";
    $("#cloudflare-api-token").value="";
    providerDialog.close();
    showNotice("Provider account connected. Discover its read-only resources from the provider account row.");
    await loadIntegrations();
  } catch(error) {
    $("#cloudflare-connect-status").textContent=error.message;
  } finally { submit.disabled=false; }
});
$("#provider-connect-dialog").addEventListener("close", () => {
  state.pendingProviderToken="";
  $("#cloudflare-api-token").value="";
  $("#cloudflare-account").innerHTML="";
  $("#cloudflare-account-field").hidden=true;
  $("#cloudflare-connect-submit").disabled=true;
});
$("#github-connections").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-github-discover]");
  if (!button) return;
  const connectionId = button.dataset.connection;
  button.disabled = true;
  const original = button.textContent;
  button.textContent = "Discovering…";
  try {
    let cursor = null, discovered = 0, complete = false, pages = 0;
    while (!complete && pages < 10) {
      const result = await api("/api/provider-connections/"+encodeURIComponent(connectionId)+"/discover",{
        method:"POST",body:JSON.stringify({resource_type:"repository",cursor})
      });
      discovered += result.discovered || 0;
      cursor = result.next_cursor;
      complete = Boolean(result.complete);
      pages++;
    }
    $("#github-workspace-notice").textContent = (complete ? "Repository discovery completed: " : "Repository discovery paused at the safe page limit: ")+discovered+" repositories across "+pages+" page(s).";
    await loadGitHubWorkspace();
  } catch (error) {
    $("#github-workspace-notice").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
});
$("#provider-connections").addEventListener("click", async (event) => {
  const disconnectButton=event.target.closest("[data-disconnect-connection]");
  if (disconnectButton) {
    const connectionId=disconnectButton.dataset.disconnectConnection;
    if (!confirm("Disconnect this provider account from XûQ Central Command Center? This removes the locally stored encrypted credential only. It does NOT revoke the token at the provider.")) return;
    disconnectButton.disabled=true;
    try {
      await api("/api/provider-connections/"+encodeURIComponent(connectionId),{method:"DELETE",body:JSON.stringify({}),headers:await approvalHeadersFor("provider.connection.disconnect","provider_connection",connectionId)});
      showNotice("Provider disconnected. The local encrypted credential was removed; revoke the token separately with the provider if it should no longer work.");
      await loadIntegrations();
    } catch(error) { showNotice(error.message); }
    finally { disconnectButton.disabled=false; }
    return;
  }
  const checkButton=event.target.closest("[data-check-connection]");
  if (checkButton) {
    const connectionId=checkButton.dataset.checkConnection;
    checkButton.disabled=true;
    try {
      const result=await api("/api/provider-connections/"+encodeURIComponent(connectionId)+"/check",{method:"POST",body:JSON.stringify({})});
      showNotice("Provider connection check: "+result.status.replaceAll("_"," ")+".");
      await loadIntegrations();
    } catch(error) { showNotice(error.message); }
    finally { checkButton.disabled=false; }
    return;
  }
  const button=event.target.closest("[data-discover]");
  if (!button) return;
  const connectionId=button.dataset.connection, resourceType=button.dataset.discover;
  button.disabled=true;
  const original=button.textContent;
  button.textContent="Discovering…";
  try {
    let cursor=null, discovered=0, complete=false, pages=0;
    while (!complete && pages<10) {
      const result=await api("/api/provider-connections/"+encodeURIComponent(connectionId)+"/discover",{method:"POST",body:JSON.stringify({resource_type:resourceType,cursor})});
      discovered+=result.discovered||0; cursor=result.next_cursor; complete=Boolean(result.complete); pages++;
    }
    const resourceLabel=({worker:"Workers",d1_database:"D1 databases",r2_bucket:"R2 buckets",kv_namespace:"Workers KV namespaces",organization:"organizations",repository:"repositories",team:"teams",user:"accounts",project:"projects"})[resourceType]||resourceType.replaceAll("_"," ");
    showNotice((complete?"Provider discovery completed: ":"Provider discovery paused after the page limit; run discovery again to continue: ")+discovered+" "+resourceLabel+" found across "+pages+" page(s).");
    await loadIntegrations();
  } catch(error) { showNotice(error.message); }
  finally { button.disabled=false; button.textContent=original; }
});


$("#resource-inventory").addEventListener("click", async (event) => {
  const lifecycleButton = event.target.closest("[data-update-lifecycle]");
  if (lifecycleButton) {
    const resourceId = lifecycleButton.dataset.updateLifecycle;
    const row = lifecycleButton.closest("tr");
    const lifecycle = row?.querySelector("[data-resource-lifecycle]")?.value;
    if (!resourceId || !lifecycle) return;
    lifecycleButton.disabled = true;
    try {
      await api("/api/resources/"+encodeURIComponent(resourceId)+"/lifecycle",{method:"PATCH",body:JSON.stringify({lifecycle})});
      $("#integrations-notice").textContent = "Resource inventory lifecycle updated. This does not change the resource at its provider.";
      await loadIntegrations();
    } catch(error) {
      $("#integrations-notice").textContent = error.message;
    } finally {
      lifecycleButton.disabled = false;
    }
    return;
  }
  const assignButton = event.target.closest("[data-assign-resource]");
  if (assignButton) {
    const resourceId = assignButton.dataset.assignResource;
    const row = assignButton.closest("tr");
    const workspace = row?.querySelector("[data-resource-workspace]");
    if (!resourceId || !workspace) return;
    assignButton.disabled = true;
    try {
      await api("/api/resources/"+encodeURIComponent(resourceId)+"/workspace",{method:"PATCH",body:JSON.stringify({workspace_id:workspace.value||null})});
      $("#integrations-notice").textContent = "Resource workspace assignment saved.";
      await loadIntegrations();
    } catch(error) {
      $("#integrations-notice").textContent = error.message;
    } finally {
      assignButton.disabled = false;
    }
    return;
  }
  const button = event.target.closest("[data-github-pulls], [data-github-insight]");
  if (!button) return;
  const repository = button.dataset.repository || "";
  const kind = button.dataset.githubInsight || "pull_requests";
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]{1,100}$/.test(repository) || !["pull_requests", "branches", "commits", "workflow_runs", "dependabot_alerts", "codeowners"].includes(kind)) {
    $("#integrations-notice").textContent = "This repository reference is invalid. Run GitHub repository discovery again.";
    return;
  }
  state.githubPullRequests = {
    connectionId: button.dataset.connection,
    repository,
    kind,
    state: $("#github-pull-request-state").value,
    items: [],
    nextPage: 1
  };
  $("#github-pull-requests-panel").hidden = false;
  $("#github-pull-requests-title").textContent = kind === "pull_requests" ? "GitHub pull request review" : kind === "branches" ? "GitHub branch inventory" : kind === "commits" ? "GitHub commit history" : kind === "workflow_runs" ? "GitHub CI/CD workflow runs" : "GitHub dependency security alerts";
  $("#github-pull-requests-context").textContent = repository+" · Read-only repository intelligence";
  $("#github-pull-request-controls").hidden = kind !== "pull_requests";
  $("#github-pull-requests-list").innerHTML = '<div class="loading">Loading '+kind.replaceAll("_"," ")+'…</div>';
  $("#github-pull-requests-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  await loadGitHubPullRequests(false);
});

$("#github-pull-request-state").addEventListener("change", async () => {
  if (!state.githubPullRequests || state.githubPullRequests.kind !== "pull_requests") return;
  state.githubPullRequests.state = $("#github-pull-request-state").value;
  state.githubPullRequests.pullRequests = [];
  state.githubPullRequests.nextPage = 1;
  await loadGitHubPullRequests(false);
});
$("#github-pull-requests-load-more").addEventListener("click", () => loadGitHubPullRequests(true));
$("#github-pull-requests-close").addEventListener("click", () => {
  $("#github-pull-requests-panel").hidden = true;
  state.githubPullRequests = null;
});

$("#load-more-resources").addEventListener("click", () => loadIntegrations(true));
$("#kind-filter").addEventListener("change", (event) => { state.kind = event.target.value; render(); });
$("#status-filter").addEventListener("change", (event) => { state.status = event.target.value; render(); });
document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
const mobileMoreDialog = $("#mobile-more-dialog");
const mobileMoreToggle = $("#mobile-more-toggle");
const closeMobileMore = () => {
  if (mobileMoreDialog.open) mobileMoreDialog.close();
  mobileMoreToggle.setAttribute("aria-expanded", "false");
};
mobileMoreToggle.addEventListener("click", () => {
  mobileMoreDialog.showModal();
  mobileMoreToggle.setAttribute("aria-expanded", "true");
  mobileMoreDialog.querySelector("[data-view]")?.focus();
});
$("#mobile-more-close").addEventListener("click", closeMobileMore);
mobileMoreDialog.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", closeMobileMore));
mobileMoreDialog.addEventListener("close", () => mobileMoreToggle.setAttribute("aria-expanded", "false"));
const syncThemeColor = () => {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", document.body.classList.contains("light") ? "#eef1fb" : "#05070f");
};
$("#theme-toggle").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("xuq-central-command-center-theme", document.body.classList.contains("light")?"light":"dark");
  syncThemeColor();
});
if (readMigratedPreference("theme") === "light") document.body.classList.add("light");
// Keep browser chrome in sync with the persisted theme before first paint.
syncThemeColor();
const now = new Date();
$("#year").textContent = now.getFullYear();
$("#today-label").textContent = new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"numeric"}).format(now).toUpperCase();
$("#hero-date").textContent = new Intl.DateTimeFormat(undefined,{month:"long",year:"numeric"}).format(now).toUpperCase();
const projectDialog = $("#project-dialog"), shortcutDialog = $("#shortcut-dialog"), providerDialog = $("#provider-connect-dialog"), approvalDialog = $("#approval-request-dialog"), taskDialog = $("#task-dialog"), agentDialog = $("#agent-dialog"), orchestrationDialog = $("#orchestration-dialog"), knowledgeDialog = $("#knowledge-dialog");
document.querySelectorAll(".close-dialog").forEach((button) => button.addEventListener("click", () => { projectDialog.close(); shortcutDialog.close(); providerDialog?.close(); approvalDialog?.close(); taskDialog?.close(); agentDialog?.close(); orchestrationDialog?.close(); knowledgeDialog?.close(); }));
const refreshParentOptions = (selected = "", exclude = "") => {
  const select=$("#project-form").elements.parent_id;
  const blocked = new Set(exclude ? [exclude] : []);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of state.projects) if (item.parent_id && blocked.has(item.parent_id) && !blocked.has(item.id)) { blocked.add(item.id); changed = true; }
  }
  const options = state.projects.filter((item)=>!blocked.has(item.id)).map((item)=>{
    let depth=0, parentId=item.parent_id, visited=new Set([item.id]);
    while(parentId && !visited.has(parentId)) { visited.add(parentId); depth++; parentId=state.projects.find((candidate)=>candidate.id===parentId)?.parent_id || null; }
    return '<option value="'+escapeHtml(item.id)+'">'+('— '.repeat(Math.min(depth,5)))+escapeHtml(item.name)+' ('+escapeHtml(item.kind)+')</option>';
  }).join("");
  select.innerHTML='<option value="">Top-level workspace</option>'+options;
  select.value=selected || "";
};
const refreshDependencyOptions = (selected = [], exclude = "") => {
  const select = $("#project-dependencies");
  const chosen = new Set(selected);
  select.innerHTML = state.projects.filter((item)=>item.id!==exclude).map((item)=>
    '<option value="'+escapeHtml(item.id)+'"'+(chosen.has(item.id)?' selected':'')+'>'+escapeHtml(item.name)+'</option>'
  ).join("");
};
$("#add-project").addEventListener("click", () => {
  $("#project-form").reset();
  refreshParentOptions();
  refreshDependencyOptions();
  $("#project-dialog-title").textContent="Add project";
  $("#project-form").dataset.mode="create";
  delete $("#project-form").dataset.id;
  projectDialog.showModal();
});
$("#add-mcp-server").addEventListener("click", () => {
  $("#mcp-server-form").elements.name.focus();
  $("#mcp-server-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#mcp-server-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  data.granted_scopes = [...form.elements.granted_scopes.selectedOptions].map((option)=>option.value);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/mcp/servers", { method: "POST", body: JSON.stringify(data) });
    form.reset();
    $("#mcp-notice").textContent = "MCP server metadata registered as unverified. No remote connection was attempted.";
    await loadMCPRegistry();
  } catch (error) { $("#mcp-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#mcp-servers").addEventListener("submit", async (event) => {
  const credentialForm = event.target.closest("[data-mcp-credential]");
  const toolForm = event.target.closest("[data-mcp-tool-form]");
  const form = credentialForm || toolForm;
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (credentialForm) {
      await api("/api/mcp/servers/"+encodeURIComponent(credentialForm.dataset.mcpCredential)+"/credential", {
        method: "PUT", body: JSON.stringify({ credential: form.elements.credential.value }),
        headers: await approvalHeadersFor("mcp.credential.store", "mcp_server", credentialForm.dataset.mcpCredential)
      });
      form.reset();
      $("#mcp-notice").textContent = "MCP credential encrypted and stored. External execution remains disabled.";
    } else {
      let inputSchema, outputSchema;
      try {
        inputSchema = JSON.parse(form.elements.input_schema.value);
        outputSchema = form.elements.output_schema.value.trim() ? JSON.parse(form.elements.output_schema.value) : null;
      } catch { $("#mcp-notice").textContent = "Tool input and output schemas must be valid JSON."; return; }
      await api("/api/mcp/servers/"+encodeURIComponent(toolForm.dataset.mcpToolForm)+"/tools", {
        method: "POST", body: JSON.stringify({
          name: form.elements.name.value, description: form.elements.description.value,
          risk_level: form.elements.risk_level.value, input_schema: inputSchema, output_schema: outputSchema
        })
      });
      $("#mcp-notice").textContent = "Tool metadata saved as disabled. No remote tool discovery or execution occurred.";
    }
    await loadMCPRegistry();
  } catch (error) { $("#mcp-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#mcp-servers").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-mcp-trust], [data-mcp-status]");
  if (!select) return;
  const card = select.closest(".mcp-server-card");
  const trust = card.querySelector("[data-mcp-trust]").value;
  const status = card.querySelector("[data-mcp-status]").value;
  select.disabled = true;
  try {
    await api("/api/mcp/servers/"+encodeURIComponent(select.dataset.mcpTrust || select.dataset.mcpStatus)+"/trust", {
      method: "PATCH", body: JSON.stringify({ trust_level: trust, status }),
      headers: await approvalHeadersFor("mcp.server.review", "mcp_server", select.dataset.mcpTrust || select.dataset.mcpStatus)
    });
    await loadMCPRegistry();
  } catch (error) { $("#mcp-notice").textContent = error.message; await loadMCPRegistry(); }
  finally { select.disabled = false; }
});
$("#mcp-servers").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-revoke-mcp-credential]");
  if (!button) return;
  if (!window.confirm("Revoke and remove this encrypted MCP credential?")) return;
  button.disabled = true;
  try {
    await api("/api/mcp/servers/"+encodeURIComponent(button.dataset.revokeMcpCredential)+"/credential", { method: "DELETE", headers: await approvalHeadersFor("mcp.credential.revoke", "mcp_server", button.dataset.revokeMcpCredential) });
    $("#mcp-notice").textContent = "MCP credential revoked. Server execution remains disabled.";
    await loadMCPRegistry();
  } catch (error) { $("#mcp-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#mcp-tools").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-preview-mcp-tool]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await api("/api/mcp/tools/"+encodeURIComponent(button.dataset.previewMcpTool)+"/preview");
    const preview = result.preview;
    $("#mcp-tool-preview").hidden = false;
    $("#mcp-tool-preview").innerHTML = '<strong>Tool schema preview · execution disabled</strong><p>'+escapeHtml(preview.reason)+'</p><pre>'+escapeHtml(preview.tool.input_schema_json)+'</pre>';
  } catch (error) { $("#mcp-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#admin-profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form).entries());
    await api("/api/admin/profile", { method: "PATCH", body: JSON.stringify(data) });
    $("#admin-notice").textContent = "Account profile saved.";
    await loadAdmin();
  } catch (error) { $("#admin-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#admin-preferences-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form).entries());
    await api("/api/admin/preferences", { method: "PATCH", body: JSON.stringify(data) });
    const theme = data.theme;
    const useLight = theme === "light" || (theme === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches);
    document.body.classList.toggle("light", Boolean(useLight));
    document.body.classList.toggle("compact", data.density === "compact");
    localStorage.setItem("xuq-central-command-center-theme", theme);
    $("#admin-notice").textContent = "Workspace preferences saved.";
    await loadAdmin();
  } catch (error) { $("#admin-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#announcement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const editingId = form.elements.announcement_id.value;
    await api(editingId ? "/api/announcements/"+encodeURIComponent(editingId) : "/api/announcements", {
      method: editingId ? "PATCH" : "POST",
      body: JSON.stringify({ title: form.elements.title.value, body: form.elements.body.value })
    });
    form.reset();
    state.editingAnnouncementId = null;
    $("#announcement-form").querySelector('button[type="submit"]').textContent = "Save announcement draft";
    $("#announcement-cancel-edit").hidden = true;
    $("#admin-notice").textContent = editingId ? "Announcement draft updated." : "Announcement draft saved. Publish it when ready.";
    await loadAnnouncements();
  } catch (error) {
    $("#admin-notice").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

const handleAnnouncementAction = async (event) => {
  const button = event.target.closest("[data-announcement-action]");
  if (!button) return;
  const action = button.dataset.announcementAction;
  const id = button.dataset.announcementId;
  if (action === "edit") {
    const item = state.announcements.find((announcement) => announcement.id === id);
    if (!item) return;
    const form = $("#announcement-form");
    form.elements.announcement_id.value = item.id;
    form.elements.title.value = item.title;
    form.elements.body.value = item.body;
    state.editingAnnouncementId = item.id;
    $("#announcement-form").querySelector('button[type="submit"]').textContent = "Update announcement draft";
    $("#announcement-cancel-edit").hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    form.elements.title.focus();
    return;
  }
  button.disabled = true;
  try {
    await api("/api/announcements/"+encodeURIComponent(id)+"/"+action, {
      method: "POST", body: JSON.stringify({})
    });
    $("#admin-notice").textContent = action === "publish" ? "Announcement published to active workspace members." : "Announcement archived.";
    await loadAnnouncements();
    await loadNotifications();
  } catch (error) {
    $("#admin-notice").textContent = error.message;
    button.disabled = false;
  }
};
$("#announcement-cancel-edit").addEventListener("click", () => {
  const form = $("#announcement-form");
  form.reset();
  state.editingAnnouncementId = null;
  $("#announcement-form").querySelector('button[type="submit"]').textContent = "Save announcement draft";
  $("#announcement-cancel-edit").hidden = true;
});
$("#admin-announcements-list").addEventListener("click", handleAnnouncementAction);
$("#announcements-list").addEventListener("click", handleAnnouncementAction);

$("#admin-notifications-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = {
      tasks: form.elements.tasks.checked, approvals: form.elements.approvals.checked,
      security: form.elements.security.checked, automation: form.elements.automation.checked,
      announcements: form.elements.announcements.checked
    };
    await api("/api/admin/notifications", { method: "PATCH", body: JSON.stringify(data) });
    $("#admin-notice").textContent = "Workspace notification preferences saved. No email or push delivery was configured.";
    await loadAdmin();
  } catch (error) { $("#admin-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#add-ai-provider").addEventListener("click", () => {
  $("#ai-provider-connection-form").elements.display_name.focus();
  $("#ai-provider-connection-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#ai-provider-connection-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-provider-connections", {
      method: "POST", body: JSON.stringify(data),
      headers: await approvalHeadersFor("ai_provider.connection.create", "ai_provider_catalog", data.provider_key)
    });
    form.reset();
    $("#ai-providers-notice").textContent = "Provider connection metadata saved as unverified. No provider request was sent.";
    await loadAIProviders();
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-provider-connections").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-ai-provider-credential]");
  if (!form) return;
  event.preventDefault();
  const credential = form.elements.credential.value;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-provider-connections/"+encodeURIComponent(form.dataset.aiProviderCredential)+"/credential", {
      method: "PUT", body: JSON.stringify({ credential }),
      headers: await approvalHeadersFor("ai_provider.credential.store", "ai_provider_connection", form.dataset.aiProviderCredential)
    });
    form.reset();
    $("#ai-providers-notice").textContent = "Credential encrypted and stored. Paid AI and model execution remain disabled.";
    await loadAIProviders();
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-provider-connections").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-revoke-ai-provider-credential]");
  if (!button) return;
  if (!window.confirm("Revoke and remove this encrypted provider credential?")) return;
  button.disabled = true;
  try {
    await api("/api/ai-provider-connections/"+encodeURIComponent(button.dataset.revokeAiProviderCredential)+"/credential", { method: "DELETE", headers: await approvalHeadersFor("ai_provider.credential.revoke", "ai_provider_connection", button.dataset.revokeAiProviderCredential) });
    $("#ai-providers-notice").textContent = "Encrypted credential revoked. Model execution remains disabled.";
    await loadAIProviders();
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-model-profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  data.capabilities = [...form.elements.capabilities.selectedOptions].map((option)=>option.value);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-model-profiles", { method: "POST", body: JSON.stringify(data) });
    form.reset();
    $("#ai-providers-notice").textContent = "Non-executable model profile saved.";
    await loadAIProviders();
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-routing-profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  data.fallback_profile_ids = [...form.elements.fallback_profile_ids.selectedOptions].map((option)=>option.value);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-routing-profiles", { method: "POST", body: JSON.stringify(data) });
    form.reset();
    $("#ai-providers-notice").textContent = "Disabled routing profile saved. No model request was made.";
    await loadAIProviders();
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-routing-profiles").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-preview-ai-route]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await api("/api/ai-routing-profiles/"+encodeURIComponent(button.dataset.previewAiRoute)+"/preview");
    const preview = result.preview;
    $("#ai-routing-preview").hidden = false;
    const diversity = preview.provider_diversity || {};
    const candidates = (preview.candidates || []).map((item)=> {
      const label = item.configuration_ready ? "CONFIGURATION READY · LIVE HEALTH NOT VERIFIED" : "BLOCKED · "+(item.readiness_issues || []).join(", ");
      return '<div class="ai-model-profile-card"><strong>'+escapeHtml(item.provider_name || "Provider unavailable")+' · '+escapeHtml(item.display_name || item.id)+'</strong><small>'+escapeHtml(item.model_key || "Model reference unavailable")+' · '+escapeHtml(item.status || "missing")+' · '+escapeHtml(item.provider_status || "unknown")+'</small><small>'+escapeHtml(label)+'</small></div>';
    }).join("");
    $("#ai-routing-preview").innerHTML = '<strong>Routing preview · execution disabled</strong><p>'+escapeHtml(preview.reason)+'</p><p>Distinct providers: '+escapeHtml(diversity.distinct_provider_count || 0)+' · Cross-provider fallback: '+(diversity.cross_provider_fallback_available ? "available" : "not configured")+' · Missing references: '+escapeHtml(diversity.missing_candidate_count || 0)+'</p>'+candidates;
  } catch (error) { $("#ai-providers-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#add-automation").addEventListener("click", () => {
  $("#automation-form").elements.name.focus();
  $("#automation-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#automation-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  let steps;
  try { steps = JSON.parse(data.steps_json); }
  catch { $("#automation-notice").textContent = "Workflow steps must be valid JSON."; return; }
  if (!Array.isArray(steps)) { $("#automation-notice").textContent = "Workflow steps must be a JSON array."; return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/automations", { method: "POST", body: JSON.stringify({ name: data.name, description: data.description, steps }) });
    form.reset();
    $("#automation-notice").textContent = "Workflow version 1 saved. No step or trigger was executed.";
    await loadAutomation();
  } catch (error) { $("#automation-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#automation-workflows").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-automation-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/automations/"+encodeURIComponent(select.dataset.automationStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadAutomation();
  } catch (error) { $("#automation-notice").textContent = error.message; await loadAutomation(); }
  finally { select.disabled = false; }
});
$("#automation-workflows").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-automation-version-form]");
  if (!form) return;
  event.preventDefault();
  let steps;
  try { steps = JSON.parse(form.elements.steps_json.value); }
  catch { $("#automation-notice").textContent = "Version steps must be valid JSON."; return; }
  if (!Array.isArray(steps)) { $("#automation-notice").textContent = "Version steps must be a JSON array."; return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/automations/"+encodeURIComponent(form.dataset.automationVersionForm)+"/versions", {
      method: "POST", body: JSON.stringify({ steps })
    });
    $("#automation-notice").textContent = "Immutable workflow version created. Existing run plans remain unchanged.";
    await loadAutomation();
  } catch (error) { $("#automation-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#automation-workflows").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-automation-trigger-form]");
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  let config;
  try { config = JSON.parse(data.config_json); }
  catch { $("#automation-notice").textContent = "Trigger configuration must be valid JSON."; return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/automations/"+encodeURIComponent(form.dataset.automationTriggerForm)+"/triggers", {
      method: "POST", body: JSON.stringify({ trigger_type: data.trigger_type, config })
    });
    $("#automation-notice").textContent = "Disabled trigger metadata saved. Scheduling and event execution remain off.";
    await loadAutomation();
  } catch (error) { $("#automation-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#automation-workflows").addEventListener("click", async (event) => {
  const dependencyAnalysis = event.target.closest("[data-analyze-automation-dependencies]");
  if (dependencyAnalysis) {
    dependencyAnalysis.disabled = true;
    try {
      const result = await api("/api/automations/"+encodeURIComponent(dependencyAnalysis.dataset.analyzeAutomationDependencies)+"/dependency-analysis");
      const lines = (result.steps || []).map((step) => "Step "+step.step_number+": "+step.status.toUpperCase()+(step.depends_on.length ? " · depends on "+step.depends_on.join(", ") : " · no prerequisites")+(step.reason ? " · "+step.reason : ""));
      $("#automation-notice").textContent = "Dependency graph valid. Deterministic order: "+(result.execution_order || []).join(" → ")+". "+lines.join("; ")+". Analysis only; no step was executed.";
    } catch (error) { $("#automation-notice").textContent = error.message; }
    finally { dependencyAnalysis.disabled = false; }
    return;
  }
  const scheduleCheck = event.target.closest("[data-check-automation-schedules]");
  if (scheduleCheck) {
    scheduleCheck.disabled = true;
    try {
      const result = await api("/api/automations/"+encodeURIComponent(scheduleCheck.dataset.checkAutomationSchedules)+"/schedule-conflicts");
      const conflicts = result.conflicts || [];
      const total = Number(result.conflict_count ?? conflicts.length);
      const totalLabel = result.analysis_truncated ? "At least "+total : String(total);
      const details = conflicts.map((item) => item.frequency+" at "+item.time_utc+" UTC: "+item.trigger_a.workflow_name+" ↔ "+item.trigger_b.workflow_name);
      const invalid = Number(result.invalid_schedule_count || 0);
      const truncated = result.conflicts_truncated ? " Only the first 100 conflict pairs are shown." : "";
      const scanLimit = result.analysis_truncated ? " Analysis was limited to the first 1,000 schedule records; review the workspace in smaller groups." : "";
      $("#automation-notice").textContent = total
        ? totalLabel+" duplicate UTC recurrence conflict(s) found. "+details.join("; ")+(invalid ? " "+invalid+" malformed schedule record(s) were ignored." : "")+truncated+scanLimit
        : "No duplicate UTC recurrence schedules found."+(invalid ? " "+invalid+" malformed schedule record(s) were ignored." : "")+scanLimit;
    } catch (error) { $("#automation-notice").textContent = error.message; }
    finally { scheduleCheck.disabled = false; }
    return;
  }
  const plan = event.target.closest("[data-plan-automation]");
  const inspect = event.target.closest("[data-inspect-automation-run]");
  const cancel = event.target.closest("[data-cancel-automation-run]");
  const button = plan || inspect || cancel;
  if (!button) return;
  button.disabled = true;
  try {
    if (plan) {
      await api("/api/automations/"+encodeURIComponent(plan.dataset.planAutomation)+"/runs", {
        method: "POST", body: JSON.stringify({ idempotency_key: crypto.randomUUID() })
      });
      $("#automation-notice").textContent = "Dry-run plan recorded. No workflow step was executed.";
      await loadAutomation();
    } else if (inspect) {
      const panel = inspect.closest(".automation-run")?.querySelector("[data-automation-run-steps]");
      if (!panel) return;
      if (!panel.hidden) { panel.hidden = true; return; }
      const result = await api("/api/automation-runs/"+encodeURIComponent(inspect.dataset.inspectAutomationRun)+"/steps");
      panel.innerHTML = (result.steps || []).map((step)=>'<div class="automation-step"><span>'+escapeHtml(step.step_number)+'</span><div><strong>'+escapeHtml(step.action_type)+'</strong><small>'+escapeHtml(step.risk_level)+' · '+escapeHtml(step.timeout_ms)+' ms · '+escapeHtml(step.retry_limit)+' retries</small></div><span class="integration-state '+(step.status==="planned"?"state-connected":"state-blocked")+'">'+escapeHtml(step.status.toUpperCase())+'</span></div>').join("");
      panel.hidden = false;
    } else if (cancel) {
      await api("/api/automation-runs/"+encodeURIComponent(cancel.dataset.cancelAutomationRun)+"/cancel", { method: "POST", body: "{}" });
      await loadAutomation();
    }
  } catch (error) { $("#automation-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#add-conversation").addEventListener("click", () => {
  $("#messenger-create-form").elements.title.focus();
  $("#messenger-create-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#messenger-create-form").elements.context_type.addEventListener("change", populateMessengerContextOptions);
$("#messenger-create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const agentIds = [...form.elements.agent_ids.selectedOptions].map((option)=>option.value);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ title: data.title, context_type: data.context_type || null, context_id: data.context_id || null, agent_ids: agentIds })
    });
    form.reset();
    populateMessengerContextOptions();
    state.selectedConversationId = result.conversation.id;
    $("#messenger-notice").textContent = "Conversation created. Agent participants are references only; no agent was activated.";
    await loadMessenger();
  } catch (error) { $("#messenger-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#conversation-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-open-conversation]");
  if (!button) return;
  try { await openMessengerConversation(button.dataset.openConversation); filterMessenger(); }
  catch (error) { $("#messenger-notice").textContent = error.message; }
});
$("#messenger-message-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.selectedConversationId) return;
  const form = event.currentTarget;
  const body = form.elements.body.value;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/conversations/"+encodeURIComponent(state.selectedConversationId)+"/messages", {
      method: "POST", body: JSON.stringify({ body })
    });
    form.reset();
    await loadMessenger();
  } catch (error) { $("#messenger-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#messenger-archive").addEventListener("click", async () => {
  if (!state.activeConversation) return;
  const nextStatus = state.activeConversation.status === "archived" ? "active" : "archived";
  try {
    await api("/api/conversations/"+encodeURIComponent(state.activeConversation.id), {
      method: "PATCH", body: JSON.stringify({ status: nextStatus })
    });
    await loadMessenger();
  } catch (error) { $("#messenger-notice").textContent = error.message; }
});
$("#add-ai-office").addEventListener("click", () => {
  $("#ai-office-form").elements.name.focus();
  $("#ai-office-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#ai-office-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-offices", { method: "POST", body: JSON.stringify(data) });
    form.reset();
    $("#ai-offices-notice").textContent = "AI Office created in manual coordination mode.";
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-office-handoff-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/ai-office-handoffs", { method: "POST", body: JSON.stringify(data) });
    form.elements.notes.value = "";
    $("#ai-offices-notice").textContent = "Handoff proposed. The task remains in the Task Engine; no agent was dispatched.";
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-offices-list").addEventListener("submit", async (event) => {
  const memberForm = event.target.closest("[data-office-member-form]");
  const resourceForm = event.target.closest("[data-office-resource-form]");
  const form = memberForm || resourceForm;
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (memberForm) {
      await api("/api/ai-offices/" + encodeURIComponent(memberForm.dataset.officeMemberForm) + "/members", {
        method: "POST", body: JSON.stringify({ agent_id: data.agent_id, membership_role: data.membership_role })
      });
      $("#ai-offices-notice").textContent = "Office membership invitation recorded. It does not activate or execute the agent.";
    } else {
      await api("/api/ai-offices/" + encodeURIComponent(resourceForm.dataset.officeResourceForm) + "/resources", {
        method: "POST", body: JSON.stringify({ resource_type: data.resource_type, resource_id: data.resource_id })
      });
      $("#ai-offices-notice").textContent = "Canonical resource linked to the office.";
    }
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-offices-list").addEventListener("change", async (event) => {
  const status = event.target.closest("[data-ai-office-status]");
  if (!status) return;
  status.disabled = true;
  try {
    await api("/api/ai-offices/" + encodeURIComponent(status.dataset.aiOfficeStatus), {
      method: "PATCH", body: JSON.stringify({ status: status.value })
    });
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; await loadAIOffices(); }
  finally { status.disabled = false; }
});
$("#ai-offices-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-office-member-status]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/ai-office-memberships/" + encodeURIComponent(button.dataset.membershipId), {
      method: "PATCH", body: JSON.stringify({ status: button.dataset.officeMemberStatus })
    });
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ai-office-handoffs").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-save-office-handoff]");
  if (!button) return;
  const row = button.closest(".integration-row");
  const select = row?.querySelector('[data-office-handoff-status="'+CSS.escape(button.dataset.saveOfficeHandoff)+'"]');
  if (!select) return;
  button.disabled = true;
  try {
    await api("/api/ai-office-handoffs/" + encodeURIComponent(button.dataset.saveOfficeHandoff), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadAIOffices();
  } catch (error) { $("#ai-offices-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#add-central-agent-intake").addEventListener("click", () => {
  $("#central-agent-intake-form").elements.title.focus();
  $("#central-agent-intake-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
$("#central-agent-intake-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api("/api/central-agent/intakes", {
      method: "POST",
      body: JSON.stringify({
        title: data.title, request_text: data.request_text, priority: data.priority,
        idempotency_key: crypto.randomUUID()
      })
    });
    form.reset();
    $("#central-agent-notice").textContent = "Task intake accepted and linked to Task Engine: " + (result.intake?.task_title || data.title);
    await loadCentralAgent();
  } catch (error) { $("#central-agent-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#add-knowledge").addEventListener("click", () => openKnowledgeEditor());
$("#knowledge-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const payload = {
    title: data.title, description: data.description, content: data.content,
    source_type: data.source_type, source_url: data.source_url || null,
    tags: String(data.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean)
  };
  try {
    if (form.dataset.mode === "edit") await api("/api/knowledge/" + encodeURIComponent(form.dataset.id), { method: "PATCH", body: JSON.stringify(payload) });
    else await api("/api/knowledge", { method: "POST", body: JSON.stringify(payload) });
    knowledgeDialog.close();
    form.reset();
    await loadKnowledge();
  } catch (error) { $("#knowledge-notice").textContent = error.message; }
});
const renderKnowledgeVersionHistory = (documentId, versions) => {
  const current = state.knowledge.find((item) => item.id === documentId);
  return versions?.length ? versions.map((version) => {
    const isCurrent = Number(version.version_number) === Number(current?.current_version);
    return '<details class="knowledge-version"><summary>Version '+escapeHtml(version.version_number)+' · '+escapeHtml(version.title)+' · '+escapeHtml(version.created_at)+'</summary><p>'+escapeHtml(version.description || "")+'</p><pre>'+escapeHtml(version.content || "")+'</pre><button class="mini-button" type="button" data-knowledge-restore="'+escapeHtml(version.id)+'" data-knowledge-document="'+escapeHtml(documentId)+'" data-version-number="'+escapeHtml(version.version_number)+'" '+(isCurrent?'disabled':'')+'>'+(isCurrent?'Current version':'Restore as new version')+'</button></details>';
  }).join("") : '<div class="integration-empty">No versions are available.</div>';
};
$("#knowledge-list").addEventListener("click", async (event) => {
  const restore = event.target.closest("[data-knowledge-restore]");
  if (restore) {
    const documentId = restore.dataset.knowledgeDocument;
    const versionNumber = restore.dataset.versionNumber;
    const note = window.prompt("Enter a reason for restoring Knowledge version " + versionNumber + ":", "Restore from version " + versionNumber);
    if (note === null || !note.trim()) return;
    if (!window.confirm("Restore this snapshot as a new version? Existing version history will remain unchanged.")) return;
    restore.disabled = true;
    try {
      await api("/api/knowledge/" + encodeURIComponent(documentId) + "/versions/" + encodeURIComponent(restore.dataset.knowledgeRestore) + "/restore", {
        method: "POST", body: JSON.stringify({ change_note: note.trim() })
      });
      $("#knowledge-notice").textContent = "Knowledge restored as a new immutable version. Earlier versions were preserved.";
      await loadKnowledge();
      const panel = $("#knowledge-list").querySelector('[data-knowledge-panel="'+CSS.escape(documentId)+'"]');
      if (panel) {
        panel.hidden = false;
        const result = await api("/api/knowledge/" + encodeURIComponent(documentId) + "/versions");
        panel.innerHTML = renderKnowledgeVersionHistory(documentId, result.versions);
      }
    } catch (error) {
      $("#knowledge-notice").textContent = error.message;
      restore.disabled = false;
    }
    return;
  }
  const edit = event.target.closest("[data-knowledge-edit]");
  if (edit) { await openKnowledgeEditor(edit.dataset.knowledgeEdit); return; }
  const versions = event.target.closest("[data-knowledge-versions]");
  if (!versions) return;
  const documentId = versions.dataset.knowledgeVersions;
  const panel = $("#knowledge-list").querySelector('[data-knowledge-panel="'+CSS.escape(documentId)+'"]');
  if (!panel) return;
  if (!panel.hidden) { panel.hidden = true; return; }
  panel.hidden = false;
  panel.innerHTML = '<div class="loading">Loading version history…</div>';
  try {
    const result = await api("/api/knowledge/" + encodeURIComponent(documentId) + "/versions");
    panel.innerHTML = renderKnowledgeVersionHistory(documentId, result.versions);
  } catch (error) { panel.textContent = error.message; }
});
$("#knowledge-freshness-list").addEventListener("click", async (event) => {
  const edit = event.target.closest("[data-knowledge-edit]");
  if (edit) await openKnowledgeEditor(edit.dataset.knowledgeEdit);
});
$("#knowledge-list").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-knowledge-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/knowledge/" + encodeURIComponent(select.dataset.knowledgeStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadKnowledge();
  } catch (error) { $("#knowledge-notice").textContent = error.message; await loadKnowledge(); }
  finally { select.disabled = false; }
});
$("#refresh-orchestrator").addEventListener("click", loadOrchestrator);
$("#capture-analytics-snapshot").addEventListener("click", async () => {
  const button = $("#capture-analytics-snapshot");
  button.disabled = true;
  try {
    await api("/api/analytics/snapshots", { method: "POST", body: "{}" });
    await loadAnalytics();
    $("#analytics-notice").textContent = "Immutable analytics snapshot captured.";
  } catch (error) { $("#analytics-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#refresh-analytics").addEventListener("click", loadAnalytics);
$("#analytics-trend-range")?.addEventListener("change", () => renderAnalyticsCharts(state.analytics, state.analyticsSnapshots));
$("#evaluate-monitoring").addEventListener("click", async () => {
  const button = $("#evaluate-monitoring");
  button.disabled = true;
  try {
    const result = await api("/api/monitoring/evaluate", { method: "POST", body: "{}" });
    state.monitoring = result.monitoring;
    renderMonitoringIncidents(result.incidents || []);
    await loadMonitoring();
    $("#monitoring-notice").textContent = "Health evaluation recorded. Active incidents were updated and resolved signals were closed.";
  } catch (error) { $("#monitoring-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#monitoring-incidents").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-incident-status]");
  const historyButton = event.target.closest("[data-incident-events]");
  if (statusButton) {
    statusButton.disabled = true;
    try {
      await api("/api/monitoring/incidents/" + encodeURIComponent(statusButton.dataset.incidentId), {
        method: "PATCH", body: JSON.stringify({ status: statusButton.dataset.incidentStatus })
      });
      await loadMonitoring();
    } catch (error) { $("#monitoring-notice").textContent = error.message; await loadMonitoring(); }
    return;
  }
  if (historyButton) {
    const target = $("#incident-events-" + CSS.escape(historyButton.dataset.incidentEvents));
    if (!target.hidden) { target.hidden = true; return; }
    historyButton.disabled = true;
    try {
      const result = await api("/api/monitoring/incidents/" + encodeURIComponent(historyButton.dataset.incidentEvents) + "/events");
      target.innerHTML = (result.events || []).map((item) =>
        '<div><strong>'+escapeHtml(item.event_type.replaceAll("."," "))+'</strong><small>'+escapeHtml(new Date(item.created_at+"Z").toLocaleString())+'</small><p>'+escapeHtml(JSON.stringify(item.details || {}))+'</p></div>'
      ).join("") || '<p class="field-help">No incident events.</p>';
      target.hidden = false;
    } catch (error) { $("#monitoring-notice").textContent = error.message; }
    finally { historyButton.disabled = false; }
  }
});
$("#refresh-monitoring").addEventListener("click", loadMonitoring);
$("#add-orchestration-plan").addEventListener("click", async () => {
  await loadOrchestrator();
  $("#orchestration-form").reset();
  state.orchestrationTaskOrder = [];
  renderOrchestrationTaskPicker();
  orchestrationDialog.showModal();
});
$("#orchestration-task-picker").addEventListener("change", (event) => {
  const input = event.target.closest("[data-orchestration-task]");
  if (!input) return;
  const id = input.dataset.orchestrationTask;
  if (input.checked && !state.orchestrationTaskOrder.includes(id)) state.orchestrationTaskOrder.push(id);
  if (!input.checked) state.orchestrationTaskOrder = state.orchestrationTaskOrder.filter((value) => value !== id);
  renderOrchestrationTaskPicker();
});
$("#orchestration-selected-tasks").addEventListener("click", (event) => {
  const move = event.target.closest("[data-move-orchestration-task]");
  const remove = event.target.closest("[data-remove-orchestration-task]");
  if (remove) state.orchestrationTaskOrder = state.orchestrationTaskOrder.filter((id) => id !== remove.dataset.removeOrchestrationTask);
  if (move) {
    const index = state.orchestrationTaskOrder.indexOf(move.dataset.moveOrchestrationTask);
    const target = index + Number(move.dataset.direction);
    if (index >= 0 && target >= 0 && target < state.orchestrationTaskOrder.length) {
      [state.orchestrationTaskOrder[index], state.orchestrationTaskOrder[target]] = [state.orchestrationTaskOrder[target], state.orchestrationTaskOrder[index]];
    }
  }
  renderOrchestrationTaskPicker();
});
$("#orchestration-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = Object.fromEntries(new FormData(form).entries());
  const taskIds = [...state.orchestrationTaskOrder];
  try {
    await api("/api/orchestration-plans", { method: "POST", body: JSON.stringify({
      title: payload.title, description: payload.description, task_ids: taskIds
    })});
    orchestrationDialog.close();
    form.reset();
    state.orchestrationTaskOrder = [];
    await loadOrchestrator();
  } catch (error) { $("#orchestrator-notice").textContent = error.message; }
});
$("#orchestration-plans").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-simulate-orchestration]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await api("/api/orchestration-plans/" + encodeURIComponent(button.dataset.simulateOrchestration) + "/simulation");
    renderOrchestrationSimulation(result.simulation);
    $("#orchestrator-notice").textContent = "Read-only simulation complete. No tasks or external systems were executed.";
  } catch (error) {
    $("#orchestrator-notice").textContent = "Simulation failed: " + error.message;
  } finally {
    button.disabled = false;
  }
});
$("#orchestration-plans").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-orchestration-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/orchestration-plans/" + encodeURIComponent(select.dataset.orchestrationStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadOrchestrator();
  } catch (error) { $("#orchestrator-notice").textContent = error.message; await loadOrchestrator(); }
  finally { select.disabled = false; }
});
$("#load-more-agent-events").addEventListener("click", async () => {
  const button = $("#load-more-agent-events");
  button.disabled = true;
  try {
    const page = await api("/api/agent-events?limit=50&offset=" + state.agentEventOffset);
    const incoming = page.events || [];
    state.agentEvents = state.agentEvents.concat(incoming);
    state.agentEventOffset += incoming.length;
    state.agentEventsHasMore = Boolean(page.page?.has_more);
    renderAgentEvents();
    filterWorkforce();
  } catch (error) {
    $("#workforce-notice").textContent = "Older workforce activity could not be loaded: " + error.message;
  } finally {
    button.disabled = false;
  }
});
$("#add-agent").addEventListener("click", () => {
  $("#agent-form").reset();
  agentDialog.showModal();
});
$("#agent-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  const capabilities = String(data.capabilities || "").split(",").map((item) => item.trim()).filter(Boolean);
  try {
    await api("/api/agents", { method: "POST", body: JSON.stringify({
      display_name: data.display_name, role: data.role, description: data.description,
      agent_type: data.agent_type, operating_mode: data.operating_mode,
      provider_key: data.provider_key || null, model_key: data.model_key || null, capabilities
    })});
    agentDialog.close();
    event.currentTarget.reset();
    await loadWorkforce();
  } catch (error) { $("#workforce-notice").textContent = error.message; }
});
const loadInfraDependencies = async () => {
  const notice = $("#infra-dependency-notice"); const list = $("#infra-dependency-list");
  if (!list || !notice) return;
  try {
    const data = await api("/api/infrastructure/dependencies");
    const nodes = Array.isArray(data.nodes) ? data.nodes : [];
    const edges = Array.isArray(data.edges) ? data.edges : [];
    for (const attr of ["data-infra-source", "data-infra-target", "data-config-baseline-resource", "data-config-drift-resource", "data-infra-deployment-resource", "data-infra-health-resource", "data-infra-capacity-resource"]) {
      const select = document.querySelector("[" + attr + "]");
      if (!select) continue;
      const previous = select.value;
      select.innerHTML = '<option value="">' + (nodes.length ? "Select resource…" : "No discovered resources — run provider discovery first") + '</option>'
        + nodes.map((n) => '<option value="'+escapeHtml(String(n.id))+'">'+escapeHtml(String(n.display_name||n.id))+' ('+escapeHtml(String(n.resource_type||""))+')</option>').join("");
      if (previous) select.value = previous;
    }
    const costSelect = document.querySelector("[data-infra-cost-resource]");
    if (costSelect && costSelect.options.length && costSelect.options[0].value === "") {
      costSelect.options[0].textContent = "Account-level (no specific resource)";
    }
    if (edges.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No dependency edges recorded yet. Discover resources, then record edges above."; }
    list.innerHTML = edges.map((edge) => '<article class="integration-row"><div><strong>'+escapeHtml(String(edge.source_name||edge.source_resource_id))+' → '+escapeHtml(String(edge.target_name||edge.target_resource_id))+'</strong><small>'+escapeHtml(String(edge.dependency_type||""))+(edge.note?' · '+escapeHtml(String(edge.note)):'')+'</small></div><div class="provider-discovery-actions"><button class="mini-button" type="button" data-infra-dependency-remove="'+escapeHtml(String(edge.id))+'">Remove</button></div></article>').join("") || '<p class="integration-empty">No dependency edges recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The infrastructure dependency graph could not be loaded.";
  }
};
$("#infra-dependency-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-dependency-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/dependencies", { method: "POST", body: JSON.stringify({ source_resource_id: data.source_resource_id, target_resource_id: data.target_resource_id, dependency_type: data.dependency_type, note: data.note }) });
    form.reset();
    await loadInfraDependencies();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The dependency edge could not be recorded.";
  } finally { button.disabled = false; }
});
$("#infra-dependency-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-infra-dependency-remove]");
  if (!button) return;
  button.disabled = true;
  const notice = $("#infra-dependency-notice");
  try {
    await api("/api/infrastructure/dependencies/"+encodeURIComponent(button.dataset.infraDependencyRemove), { method: "DELETE" });
    await loadInfraDependencies();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The dependency edge could not be removed.";
    button.disabled = false;
  }
});
$("#config-baseline-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#config-drift-notice");
  let config;
  try { config = JSON.parse(String(data.config || "")); } catch { notice.hidden = false; notice.textContent = "The configuration must be valid JSON."; return; }
  button.disabled = true;
  try {
    await api("/api/infrastructure/baselines", { method: "POST", body: JSON.stringify({ resource_id: data.resource_id, config }) });
    form.reset();
    notice.hidden = false;
    notice.textContent = "Configuration observation recorded.";
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The configuration observation could not be recorded.";
  } finally { button.disabled = false; }
});
$("#config-drift-check").addEventListener("click", async () => {
  const select = document.querySelector("[data-config-drift-resource]");
  const reportBox = $("#config-drift-report");
  const notice = $("#config-drift-notice");
  if (!select || !select.value) { notice.hidden = false; notice.textContent = "Choose a resource."; return; }
  try {
    const report = await api("/api/infrastructure/baselines/" + encodeURIComponent(select.value) + "/drift");
    const stateText = {
      unavailable_evidence: "Unavailable evidence: no configuration observations recorded for this resource.",
      insufficient_observations: "Insufficient observations: at least two observations are required before drift can be judged. Absence of drift evidence is not proof of no drift.",
      drift_detected: "Drift detected between the newest configuration observations.",
      no_drift_detected: "No drift detected between the newest configuration observations."
    }[report.state] || "Unknown drift state.";
    notice.hidden = false;
    notice.textContent = stateText;
    const rows = [...(report.changed || []).map((item) => ({ kind: "changed", item })),
      ...(report.added || []).map((item) => ({ kind: "added", item })),
      ...(report.removed || []).map((item) => ({ kind: "removed", item }))];
    reportBox.innerHTML = rows.map(({ kind, item }) => '<article class="integration-row"><div><strong>' + escapeHtml(kind) + ': ' + escapeHtml(String(item.key)) + '</strong><small>baseline: ' + escapeHtml(JSON.stringify(item.baseline ?? null)) + ' · current: ' + escapeHtml(JSON.stringify(item.current ?? null)) + '</small></div></article>').join("")
      || '<p class="integration-empty">No per-key differences to list.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The drift report could not be loaded.";
  }
});
const INFRA_DEPLOYMENT_ACTIONS = {
  planned: [["in_progress", "Start"], ["failed", "Mark failed"]],
  in_progress: [["succeeded", "Succeeded"], ["failed", "Failed"], ["rolled_back", "Rolled back"]],
  succeeded: [["failed", "Mark failed"], ["rolled_back", "Rolled back"]],
  failed: [["in_progress", "Retry"], ["succeeded", "Succeeded"], ["rolled_back", "Rolled back"]],
  rolled_back: [["planned", "Reopen"]]
};
const loadInfraDeployments = async () => {
  const notice = $("#infra-deployment-notice"); const list = $("#infra-deployment-list"); const summary = $("#infra-deployment-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/deployments?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.deployments) ? data.deployments : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No deployment records yet. Record the first deployment above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' deployment record' + (counts.total === 1 ? "" : "s") + '</strong><small>planned ' + (counts.by_status.planned || 0) + ' · in progress ' + (counts.by_status.in_progress || 0) + ' · succeeded ' + (counts.by_status.succeeded || 0) + ' · failed ' + (counts.by_status.failed || 0) + ' · rolled back ' + (counts.by_status.rolled_back || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "planned");
      const actions = (INFRA_DEPLOYMENT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-infra-deployment-status="' + escapeHtml(next) + '" data-infra-deployment-id="' + id + '">' + escapeHtml(label) + '</button>').join("");
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.resource_name || item.resource_id || "")) + ' · ' + escapeHtml(String(item.version_ref || "")) + '</strong><small>' + escapeHtml(String(item.resource_type || "")) + ' · ' + escapeHtml(status.replaceAll("_", " ")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No deployment records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The deployment register could not be loaded.";
  }
};
$("#infra-deployment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-deployment-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/deployments", { method: "POST", body: JSON.stringify({ resource_id: data.resource_id, version_ref: data.version_ref, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadInfraDeployments();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The deployment record could not be created.";
  } finally { button.disabled = false; }
});
$("#infra-deployment-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-infra-deployment-status]");
  if (!button) return;
  button.disabled = true;
  const notice = $("#infra-deployment-notice");
  try {
    await api("/api/infrastructure/deployments/" + encodeURIComponent(button.dataset.infraDeploymentId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.infraDeploymentStatus }) });
    await loadInfraDeployments();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The deployment record could not be updated.";
    button.disabled = false;
  }
});
const loadInfraHealth = async () => {
  const notice = $("#infra-health-notice"); const list = $("#infra-health-list"); const summary = $("#infra-health-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/health");
    const counts = data.counts || { resources_observed: 0, by_state: {}, total_observations: 0 };
    const resources = Array.isArray(data.resources) ? data.resources : [];
    if (resources.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No health observations recorded yet. Record the first observation above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.resources_observed + ' resource' + (counts.resources_observed === 1 ? "" : "s") + ' observed</strong><small>healthy ' + (counts.by_state.healthy || 0) + ' · degraded ' + (counts.by_state.degraded || 0) + ' · down ' + (counts.by_state.down || 0) + ' · attention ' + (counts.by_state.attention || 0) + ' · unknown ' + (counts.by_state.unknown || 0) + ' · ' + counts.total_observations + ' total observations</small></div></article>';
    list.innerHTML = resources.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.display_name || item.resource_id || "")) + '</strong><small>' + escapeHtml(String(item.resource_type || "")) + ' · ' + escapeHtml(String(item.current_state || "unknown")) + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div><div class="provider-discovery-actions"><button class="mini-button" type="button" data-infra-health-history="' + escapeHtml(String(item.resource_id)) + '">History</button></div></article>').join("") || '<p class="integration-empty">No health observations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The infrastructure health overview could not be loaded.";
  }
};
$("#infra-health-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-health-notice");
  let details = {};
  if (String(data.details || "").trim()) {
    try { details = JSON.parse(String(data.details)); } catch { notice.hidden = false; notice.textContent = "The observation details must be valid JSON."; return; }
  }
  button.disabled = true;
  try {
    await api("/api/infrastructure/health", { method: "POST", body: JSON.stringify({ resource_id: data.resource_id, state: data.state, details }) });
    form.reset();
    notice.hidden = true;
    await loadInfraHealth();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The health observation could not be recorded.";
  } finally { button.disabled = false; }
});
$("#infra-health-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-infra-health-history]");
  if (!button) return;
  const notice = $("#infra-health-notice");
  const list = $("#infra-health-list");
  try {
    const data = await api("/api/infrastructure/health/" + encodeURIComponent(button.dataset.infraHealthHistory));
    const history = Array.isArray(data.history) ? data.history : [];
    notice.hidden = false;
    notice.textContent = history.length ? "Observation history for " + button.dataset.infraHealthHistory + " (" + history.length + "):" : "No observations recorded for this resource.";
    if (history.length) {
      list.innerHTML = history.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.state || "unknown")) + '</strong><small>' + escapeHtml(String(item.recorded_at || "")) + ' · ' + escapeHtml(String(item.recorded_by || "")) + '</small></div></article>').join("");
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The health history could not be loaded.";
  }
});
const INFRA_ENVIRONMENT_ACTIONS = {
  active: [["inactive", "Deactivate"], ["archived", "Archive"]],
  inactive: [["active", "Activate"], ["archived", "Archive"]],
  archived: [["active", "Restore"]]
};
const loadInfraEnvironments = async () => {
  const notice = $("#infra-environment-notice"); const list = $("#infra-environment-list"); const summary = $("#infra-environment-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/environments?limit=100");
    const counts = data.counts || { total: 0, by_status: {}, by_type: {} };
    const items = Array.isArray(data.environments) ? data.environments : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No environments recorded yet. Record the first environment above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' environment' + (counts.total === 1 ? "" : "s") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · inactive ' + (counts.by_status.inactive || 0) + ' · archived ' + (counts.by_status.archived || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (INFRA_ENVIRONMENT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-infra-environment-status="' + escapeHtml(next) + '" data-infra-environment-id="' + id + '">' + escapeHtml(label) + '</button>').join("");
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.name || "")) + ' · ' + escapeHtml(String(item.environment_type || "")) + '</strong><small>' + escapeHtml(status) + (item.description ? ' · ' + escapeHtml(String(item.description)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No environments recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The environment registry could not be loaded.";
  }
};
$("#infra-environment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-environment-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/environments", { method: "POST", body: JSON.stringify({ name: data.name, environment_type: data.environment_type, description: data.description }) });
    form.reset();
    notice.hidden = true;
    await loadInfraEnvironments();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The environment could not be recorded.";
  } finally { button.disabled = false; }
});
$("#infra-environment-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-infra-environment-status]");
  if (!button) return;
  button.disabled = true;
  const notice = $("#infra-environment-notice");
  try {
    await api("/api/infrastructure/environments/" + encodeURIComponent(button.dataset.infraEnvironmentId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.infraEnvironmentStatus }) });
    await loadInfraEnvironments();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The environment could not be updated.";
    button.disabled = false;
  }
});
const loadInfraCapacity = async () => {
  const notice = $("#infra-capacity-notice"); const list = $("#infra-capacity-list"); const summary = $("#infra-capacity-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/capacity");
    const counts = data.counts || { metrics_observed: 0, by_state: {}, threshold_exceeded: 0, total_observations: 0 };
    const items = Array.isArray(data.observations) ? data.observations : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No capacity observations recorded yet. Record the first observation above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.metrics_observed + ' metric' + (counts.metrics_observed === 1 ? "" : "s") + ' observed</strong><small>ok ' + (counts.by_state.ok || 0) + ' · warning ' + (counts.by_state.warning || 0) + ' · critical ' + (counts.by_state.critical || 0) + ' · unknown ' + (counts.by_state.unknown || 0) + ' · ' + counts.threshold_exceeded + ' at/above 90% · ' + counts.total_observations + ' total observations</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.display_name || item.resource_id || "")) + ' · ' + escapeHtml(String(item.metric_key || "")) + '</strong><small>' + escapeHtml(String(item.state || "unknown")) + ' · ' + escapeHtml(String(item.used_value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + (item.total_value !== null && item.total_value !== undefined ? ' / ' + escapeHtml(String(item.total_value)) : ' (unlimited)') + (item.utilization_percent !== null && item.utilization_percent !== undefined ? ' · ' + escapeHtml(String(item.utilization_percent)) + '% used' : '') + (item.above_threshold ? ' · ABOVE THRESHOLD' : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div><div class="provider-discovery-actions"><button class="mini-button" type="button" data-infra-capacity-history="' + escapeHtml(String(item.resource_id)) + '">History</button></div></article>').join("") || '<p class="integration-empty">No capacity observations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The capacity overview could not be loaded.";
  }
};
$("#infra-capacity-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-capacity-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/capacity", { method: "POST", body: JSON.stringify({ resource_id: data.resource_id, metric_key: data.metric_key, used_value: data.used_value, total_value: data.total_value, unit: data.unit, state: data.state }) });
    form.reset();
    notice.hidden = true;
    await loadInfraCapacity();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The capacity observation could not be recorded.";
  } finally { button.disabled = false; }
});
$("#infra-capacity-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-infra-capacity-history]");
  if (!button) return;
  const notice = $("#infra-capacity-notice");
  const list = $("#infra-capacity-list");
  try {
    const data = await api("/api/infrastructure/capacity/" + encodeURIComponent(button.dataset.infraCapacityHistory));
    const history = Array.isArray(data.history) ? data.history : [];
    notice.hidden = false;
    notice.textContent = history.length ? "Capacity history for " + button.dataset.infraCapacityHistory + " (" + history.length + "):" : "No observations recorded for this resource.";
    if (history.length) {
      list.innerHTML = history.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.metric_key || "")) + ' · ' + escapeHtml(String(item.state || "unknown")) + '</strong><small>' + escapeHtml(String(item.used_value)) + (item.total_value !== null && item.total_value !== undefined ? ' / ' + escapeHtml(String(item.total_value)) : '') + (item.utilization_percent !== null && item.utilization_percent !== undefined ? ' · ' + escapeHtml(String(item.utilization_percent)) + '% used' : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("");
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The capacity history could not be loaded.";
  }
});
const loadInfraCosts = async () => {
  const notice = $("#infra-cost-notice"); const list = $("#infra-cost-list"); const summary = $("#infra-cost-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/costs?limit=100");
    const totals = data.totals || { record_count: 0, by_currency: [], by_category: [], by_resource: [] };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No cost records yet. Record the first cost above."; }
    const currencyText = totals.by_currency.map((row) => row.total_amount.toFixed(2) + " " + row.currency + " (" + row.record_count + ")").join(" · ") || "none";
    const categoryText = totals.by_category.slice(0, 5).map((row) => escapeHtml(row.category) + ": " + row.total_amount.toFixed(2)).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.record_count + ' record' + (totals.record_count === 1 ? "" : "s") + ' in view</strong><small>totals: ' + escapeHtml(currencyText) + '</small></div></article><article class="integration-row"><div><strong>By category</strong><small>' + categoryText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.resource_name || "Account-level")) + ' · ' + escapeHtml(String(item.cost_period || "")) + '</strong><small>' + escapeHtml(String(item.amount)) + ' ' + escapeHtml(String(item.currency || "")) + ' · ' + escapeHtml(String(item.category || "other")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No cost records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The cost register could not be loaded.";
  }
};
$("#infra-cost-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infra-cost-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/costs", { method: "POST", body: JSON.stringify({ resource_id: data.resource_id || null, cost_period: data.cost_period, amount: data.amount, currency: data.currency, category: data.category, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadInfraCosts();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The cost record could not be recorded.";
  } finally { button.disabled = false; }
});
const KNOWLEDGE_GAP_ACTIONS = {
  open: [["investigating", "Investigate"], ["resolved", "Resolve"]],
  investigating: [["open", "Reopen"], ["resolved", "Resolve"]],
  resolved: [["open", "Reopen"]]
};
const loadKnowledgeGaps = async () => {
  const notice = $("#knowledge-gap-notice"); const list = $("#knowledge-gap-list"); const summary = $("#knowledge-gap-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/knowledge/gaps?limit=50");
    const counts = data.counts || { total: 0, by_status: {}, by_priority: {}, open_critical: 0 };
    const items = Array.isArray(data.gaps) ? data.gaps : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No knowledge gaps recorded yet. Record the first gap above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' gap' + (counts.total === 1 ? "" : "s") + '</strong><small>open ' + (counts.by_status.open || 0) + ' · investigating ' + (counts.by_status.investigating || 0) + ' · resolved ' + (counts.by_status.resolved || 0) + (counts.open_critical ? ' · ' + counts.open_critical + ' open critical' : '') + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "open");
      const actions = (KNOWLEDGE_GAP_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-knowledge-gap-status="' + escapeHtml(next) + '" data-knowledge-gap-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-knowledge-gap-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.topic || "")) + ' · ' + escapeHtml(String(item.priority || "")) + '</strong><small>' + escapeHtml(status.replaceAll("_", " ")) + (item.source_hint ? ' · ' + escapeHtml(String(item.source_hint)) : '') + (item.resolution_notes ? ' · ' + escapeHtml(String(item.resolution_notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No knowledge gaps recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The knowledge gap register could not be loaded.";
  }
};
$("#knowledge-gap-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#knowledge-gap-notice");
  button.disabled = true;
  try {
    await api("/api/knowledge/gaps", { method: "POST", body: JSON.stringify({ topic: data.topic, priority: data.priority, source_hint: data.source_hint, description: data.description }) });
    form.reset();
    notice.hidden = true;
    await loadKnowledgeGaps();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The knowledge gap could not be recorded.";
  } finally { button.disabled = false; }
});
$("#knowledge-gap-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-knowledge-gap-status]");
  const historyButton = event.target.closest("[data-knowledge-gap-history]");
  const notice = $("#knowledge-gap-notice");
  const button = statusButton || historyButton;
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/knowledge/gaps/" + encodeURIComponent(button.dataset.knowledgeGapId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.knowledgeGapStatus }) });
      await loadKnowledgeGaps();
    } else {
      const data = await api("/api/knowledge/gaps/" + encodeURIComponent(button.dataset.knowledgeGapHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Gap history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this gap.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The knowledge gap could not be updated.";
    button.disabled = false;
  }
});
const RECOVERY_CASE_ACTIONS = {
  open: [["in_progress", "Start recovery"], ["abandoned", "Abandon"]],
  in_progress: [["recovered", "Mark recovered"], ["abandoned", "Abandon"]],
  recovered: [["open", "Reopen"]],
  abandoned: [["open", "Reopen"]]
};
const loadRecoveryCases = async () => {
  const notice = $("#recovery-case-notice"); const list = $("#recovery-case-list"); const summary = $("#recovery-case-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/recovery-cases?limit=50");
    const counts = data.counts || { total: 0, by_status: {}, by_failure_class: {}, open_blocked: 0 };
    const items = Array.isArray(data.cases) ? data.cases : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No recovery cases recorded yet. Record the first case above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' case' + (counts.total === 1 ? "" : "s") + '</strong><small>open ' + (counts.by_status.open || 0) + ' · in progress ' + (counts.by_status.in_progress || 0) + ' · recovered ' + (counts.by_status.recovered || 0) + ' · abandoned ' + (counts.by_status.abandoned || 0) + (counts.open_blocked ? ' · ' + counts.open_blocked + ' open blocked' : '') + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "open");
      const actions = (RECOVERY_CASE_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-recovery-case-status="' + escapeHtml(next) + '" data-recovery-case-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-recovery-case-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + ' · ' + escapeHtml(String(item.failure_class || "other")) + '</strong><small>' + escapeHtml(status.replaceAll("_", " ")) + (item.recovery_plan ? ' · ' + escapeHtml(String(item.recovery_plan)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No recovery cases recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery case register could not be loaded.";
  }
};
$("#recovery-case-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#recovery-case-notice");
  button.disabled = true;
  try {
    await api("/api/recovery-cases", { method: "POST", body: JSON.stringify({ title: data.title, failure_class: data.failure_class, recovery_plan: data.recovery_plan }) });
    form.reset();
    notice.hidden = true;
    await loadRecoveryCases();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery case could not be recorded.";
  } finally { button.disabled = false; }
});
$("#recovery-case-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-recovery-case-status]");
  const historyButton = event.target.closest("[data-recovery-case-history]");
  const button = statusButton || historyButton;
  const notice = $("#recovery-case-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/recovery-cases/" + encodeURIComponent(button.dataset.recoveryCaseId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.recoveryCaseStatus }) });
      await loadRecoveryCases();
    } else {
      const data = await api("/api/recovery-cases/" + encodeURIComponent(button.dataset.recoveryCaseHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Case history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this case.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery case could not be updated.";
    button.disabled = false;
  }
});
const loadProviderUsage = async () => {
  const notice = $("#provider-usage-notice"); const list = $("#provider-usage-list"); const summary = $("#provider-usage-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/provider-usage?limit=100");
    const totals = data.totals || { observation_count: 0, by_provider: [], by_metric: [] };
    const items = Array.isArray(data.observations) ? data.observations : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No usage observations recorded yet. Record the first observation above."; }
    const providerText = totals.by_provider.map((row) => row.provider_key + ": " + row.total_value + " (" + row.observation_count + ")").join(" · ") || "none";
    const metricText = totals.by_metric.slice(0, 5).map((row) => escapeHtml(row.metric_key) + ": " + row.total_value + (row.unit ? " " + escapeHtml(row.unit) : "")).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.observation_count + ' observation' + (totals.observation_count === 1 ? "" : "s") + ' in view</strong><small>by provider: ' + escapeHtml(providerText) + '</small></div></article><article class="integration-row"><div><strong>By metric</strong><small>' + metricText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.provider_key || "")) + ' · ' + escapeHtml(String(item.metric_key || "")) + '</strong><small>' + escapeHtml(String(item.value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + ' · ' + escapeHtml(String(item.usage_period || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No usage observations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The usage register could not be loaded.";
  }
};
$("#provider-usage-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#provider-usage-notice");
  button.disabled = true;
  try {
    await api("/api/provider-usage", { method: "POST", body: JSON.stringify({ provider_key: data.provider_key, metric_key: data.metric_key, value: data.value, unit: data.unit, usage_period: data.usage_period }) });
    form.reset();
    notice.hidden = true;
    await loadProviderUsage();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The usage observation could not be recorded.";
  } finally { button.disabled = false; }
});
const loadProviderCosts = async () => {
  const notice = $("#provider-cost-notice"); const list = $("#provider-cost-list"); const summary = $("#provider-cost-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/ai-provider-costs?limit=100");
    const totals = data.totals || { record_count: 0, by_currency: [], by_provider: [], by_category: [] };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No provider cost records yet. Record the first cost above."; }
    const currencyText = totals.by_currency.map((row) => row.total_amount.toFixed(2) + " " + row.currency + " (" + row.record_count + ")").join(" · ") || "none";
    const providerText = totals.by_provider.slice(0, 5).map((row) => escapeHtml(row.provider_key) + ": " + row.total_amount.toFixed(2)).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.record_count + ' record' + (totals.record_count === 1 ? "" : "s") + ' in view</strong><small>totals: ' + escapeHtml(currencyText) + '</small></div></article><article class="integration-row"><div><strong>By provider</strong><small>' + providerText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.provider_key || "")) + ' · ' + escapeHtml(String(item.cost_period || "")) + '</strong><small>' + escapeHtml(String(item.amount)) + ' ' + escapeHtml(String(item.currency || "")) + ' · ' + escapeHtml(String(item.category || "other")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No provider cost records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The provider cost register could not be loaded.";
  }
};
$("#provider-cost-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#provider-cost-notice");
  button.disabled = true;
  try {
    await api("/api/ai-provider-costs", { method: "POST", body: JSON.stringify({ provider_key: data.provider_key, cost_period: data.cost_period, amount: data.amount, currency: data.currency, category: data.category }) });
    form.reset();
    notice.hidden = true;
    await loadProviderCosts();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The cost record could not be recorded.";
  } finally { button.disabled = false; }
});
const loadProviderRateLimits = async () => {
  const notice = $("#provider-rate-limit-notice"); const list = $("#provider-rate-limit-list"); const summary = $("#provider-rate-limit-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/provider-rate-limits?limit=100");
    const totals = data.totals || { observation_count: 0, by_provider: [] };
    const items = Array.isArray(data.observations) ? data.observations : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No rate limit observations recorded yet. Record the first observation above."; }
    const providerText = totals.by_provider.map((row) => row.provider_key + " (" + row.observation_count + ")").join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.observation_count + ' observation' + (totals.observation_count === 1 ? "" : "s") + ' in view</strong><small>by provider: ' + escapeHtml(providerText) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const peak = Number(item.observed_peak ?? 0);
      const limitValue = Number(item.limit_value ?? 0);
      const pct = limitValue > 0 ? Math.round((peak / limitValue) * 1000) / 10 : null;
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.provider_key || "")) + ' · ' + escapeHtml(String(item.limit_key || "")) + '</strong><small>limit ' + escapeHtml(String(item.limit_value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + ' · peak ' + escapeHtml(String(item.observed_peak)) + (pct !== null ? ' (' + escapeHtml(String(pct)) + '% of limit)' : '') + ' · ' + escapeHtml(String(item.rate_limit_period || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div></article>';
    }).join("") || '<p class="integration-empty">No rate limit observations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The rate limit register could not be loaded.";
  }
};
$("#provider-rate-limit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#provider-rate-limit-notice");
  button.disabled = true;
  try {
    await api("/api/provider-rate-limits", { method: "POST", body: JSON.stringify({ provider_key: data.provider_key, limit_key: data.limit_key, limit_value: data.limit_value, observed_peak: data.observed_peak, unit: data.unit, rate_limit_period: data.rate_limit_period }) });
    form.reset();
    notice.hidden = true;
    await loadProviderRateLimits();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The rate limit observation could not be recorded.";
  } finally { button.disabled = false; }
});
const loadProviderCredentialEvents = async () => {
  const notice = $("#provider-credential-event-notice"); const list = $("#provider-credential-event-list"); const summary = $("#provider-credential-event-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/provider-credential-events?limit=100");
    const totals = data.totals || { event_count: 0, by_provider: [], by_event_type: [], latest_by_provider: [] };
    const items = Array.isArray(data.events) ? data.events : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No credential events recorded yet. Record the first event above."; }
    const typeText = totals.by_event_type.map((row) => row.event_type + " (" + row.event_count + ")").join(" · ") || "none";
    const latestText = totals.latest_by_provider.map((row) => escapeHtml(row.provider_key) + ": " + escapeHtml(row.event_type) + (row.expiry_date ? " (expires " + escapeHtml(row.expiry_date) + ")" : "")).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.event_count + ' event' + (totals.event_count === 1 ? "" : "s") + ' in view</strong><small>by type: ' + escapeHtml(typeText) + '</small></div></article><article class="integration-row"><div><strong>Latest per provider</strong><small>' + latestText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.provider_key || "")) + ' · ' + escapeHtml(String(item.event_type || "")) + '</strong><small>' + (item.expiry_date ? 'expires ' + escapeHtml(String(item.expiry_date)) + ' · ' : '') + escapeHtml(String(item.recorded_at || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div></article>').join("") || '<p class="integration-empty">No credential events recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The credential governance register could not be loaded.";
  }
};
$("#provider-credential-event-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#provider-credential-event-notice");
  button.disabled = true;
  try {
    await api("/api/provider-credential-events", { method: "POST", body: JSON.stringify({ provider_key: data.provider_key, event_type: data.event_type, expiry_date: data.expiry_date, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadProviderCredentialEvents();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The credential event could not be recorded.";
  } finally { button.disabled = false; }
});
const FAILOVER_POLICY_ACTIONS = {
  draft: [["active", "Activate"], ["disabled", "Disable"]],
  active: [["disabled", "Disable"]],
  disabled: [["active", "Reactivate"], ["draft", "Reset to draft"]]
};
const loadFailoverPolicies = async () => {
  const notice = $("#failover-policy-notice"); const list = $("#failover-policy-list"); const summary = $("#failover-policy-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/provider-failover-policies?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.policies) ? data.policies : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No failover policies recorded yet. Record the first policy above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' polic' + (counts.total === 1 ? "y" : "ies") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · draft ' + (counts.by_status.draft || 0) + ' · disabled ' + (counts.by_status.disabled || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "draft");
      let fallbacks = [];
      try { fallbacks = JSON.parse(String(item.fallback_providers_json || "[]")); } catch { fallbacks = []; }
      const actions = (FAILOVER_POLICY_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-failover-policy-status="' + escapeHtml(next) + '" data-failover-policy-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-failover-policy-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.name || "")) + ' · ' + escapeHtml(String(item.primary_provider_key || "")) + '</strong><small>' + escapeHtml(status) + ' · fallbacks: ' + escapeHtml(fallbacks.join(", ") || "none") + ' · trigger: ' + escapeHtml(String(item.trigger_class || "any")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No failover policies recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The failover policy register could not be loaded.";
  }
};
$("#failover-policy-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#failover-policy-notice");
  button.disabled = true;
  try {
    await api("/api/provider-failover-policies", { method: "POST", body: JSON.stringify({ name: data.name, primary_provider_key: data.primary_provider_key, fallback_providers: data.fallback_providers, trigger_class: data.trigger_class }) });
    form.reset();
    notice.hidden = true;
    await loadFailoverPolicies();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The failover policy could not be recorded.";
  } finally { button.disabled = false; }
});
$("#failover-policy-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-failover-policy-status]");
  const historyButton = event.target.closest("[data-failover-policy-history]");
  const button = statusButton || historyButton;
  const notice = $("#failover-policy-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/provider-failover-policies/" + encodeURIComponent(button.dataset.failoverPolicyId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.failoverPolicyStatus }) });
      await loadFailoverPolicies();
    } else {
      const data = await api("/api/provider-failover-policies/" + encodeURIComponent(button.dataset.failoverPolicyHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Policy history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this policy.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The failover policy could not be updated.";
    button.disabled = false;
  }
});
const loadModelEvaluations = async () => {
  const notice = $("#model-evaluation-notice"); const list = $("#model-evaluation-list"); const summary = $("#model-evaluation-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/model-evaluations?limit=100");
    const totals = data.totals || { record_count: 0, by_model: [] };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No model evaluations recorded yet. Record the first evaluation above."; }
    const modelText = totals.by_model.map((row) => escapeHtml(row.provider_key + "/" + row.model_key) + ": " + escapeHtml(row.latest_verdict) + (row.average_score !== null && row.average_score !== undefined ? " (avg " + escapeHtml(String(row.average_score)) + ", " + row.record_count + ")" : " (" + row.record_count + ")")).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.record_count + ' record' + (totals.record_count === 1 ? "" : "s") + ' in view</strong><small>by model: ' + modelText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.provider_key || "")) + ' / ' + escapeHtml(String(item.model_key || "")) + ' · ' + escapeHtml(String(item.dimension || "other")) + '</strong><small>' + (item.score !== null && item.score !== undefined ? 'score ' + escapeHtml(String(item.score)) + ' · ' : '') + escapeHtml(String(item.verdict || "unknown")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No model evaluations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The model evaluation register could not be loaded.";
  }
};
$("#model-evaluation-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#model-evaluation-notice");
  button.disabled = true;
  try {
    await api("/api/model-evaluations", { method: "POST", body: JSON.stringify({ provider_key: data.provider_key, model_key: data.model_key, dimension: data.dimension, score: data.score, verdict: data.verdict }) });
    form.reset();
    notice.hidden = true;
    await loadModelEvaluations();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The model evaluation could not be recorded.";
  } finally { button.disabled = false; }
});
const INTEGRATION_RECOVERY_ACTIONS = {
  open: [["in_progress", "Start recovery"], ["abandoned", "Abandon"]],
  in_progress: [["recovered", "Mark recovered"], ["abandoned", "Abandon"]],
  recovered: [["open", "Reopen"]],
  abandoned: [["open", "Reopen"]]
};
const loadIntegrationRecovery = async () => {
  const notice = $("#integration-recovery-notice"); const list = $("#integration-recovery-list"); const summary = $("#integration-recovery-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/integration-recovery-cases?limit=50");
    const counts = data.counts || { total: 0, by_status: {}, by_failure_class: {}, open_unavailable: 0 };
    const items = Array.isArray(data.cases) ? data.cases : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No recovery cases recorded yet. Record the first case above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' case' + (counts.total === 1 ? "" : "s") + '</strong><small>open ' + (counts.by_status.open || 0) + ' · in progress ' + (counts.by_status.in_progress || 0) + ' · recovered ' + (counts.by_status.recovered || 0) + ' · abandoned ' + (counts.by_status.abandoned || 0) + (counts.open_unavailable ? ' · ' + counts.open_unavailable + ' open unavailable' : '') + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "open");
      const actions = (INTEGRATION_RECOVERY_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-integration-recovery-status="' + escapeHtml(next) + '" data-integration-recovery-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-integration-recovery-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + ' · ' + escapeHtml(String(item.failure_class || "other")) + '</strong><small>' + escapeHtml(status.replaceAll("_", " ")) + (item.recovery_plan ? ' · ' + escapeHtml(String(item.recovery_plan)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No recovery cases recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The integration recovery register could not be loaded.";
  }
};
$("#integration-recovery-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#integration-recovery-notice");
  button.disabled = true;
  try {
    await api("/api/integration-recovery-cases", { method: "POST", body: JSON.stringify({ title: data.title, failure_class: data.failure_class, recovery_plan: data.recovery_plan }) });
    form.reset();
    notice.hidden = true;
    await loadIntegrationRecovery();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery case could not be recorded.";
  } finally { button.disabled = false; }
});
$("#integration-recovery-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-integration-recovery-status]");
  const historyButton = event.target.closest("[data-integration-recovery-history]");
  const button = statusButton || historyButton;
  const notice = $("#integration-recovery-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/integration-recovery-cases/" + encodeURIComponent(button.dataset.integrationRecoveryId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.integrationRecoveryStatus }) });
      await loadIntegrationRecovery();
    } else {
      const data = await api("/api/integration-recovery-cases/" + encodeURIComponent(button.dataset.integrationRecoveryHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Case history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this case.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery case could not be updated.";
    button.disabled = false;
  }
});
const INTEGRATION_VERSION_ACTIONS = {
  current: [["superseded", "Supersede"], ["retired", "Retire"]],
  superseded: [["retired", "Retire"], ["current", "Restore as current"]],
  retired: [["superseded", "Un-retire"]]
};
const loadIntegrationVersions = async () => {
  const notice = $("#integration-version-notice"); const list = $("#integration-version-list"); const summary = $("#integration-version-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/integration-versions?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No version records yet. Record the first version above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' record' + (counts.total === 1 ? "" : "s") + '</strong><small>current ' + (counts.by_status.current || 0) + ' · superseded ' + (counts.by_status.superseded || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "current");
      const actions = (INTEGRATION_VERSION_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-integration-version-status="' + escapeHtml(next) + '" data-integration-version-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-integration-version-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.version_ref || "")) + '</strong><small>' + escapeHtml(status) + (item.change_summary ? ' · ' + escapeHtml(String(item.change_summary)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No version records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The integration version register could not be loaded.";
  }
};
$("#integration-version-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#integration-version-notice");
  button.disabled = true;
  try {
    await api("/api/integration-versions", { method: "POST", body: JSON.stringify({ version_ref: data.version_ref, change_summary: data.change_summary }) });
    form.reset();
    notice.hidden = true;
    await loadIntegrationVersions();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The version record could not be recorded.";
  } finally { button.disabled = false; }
});
$("#integration-version-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-integration-version-status]");
  const historyButton = event.target.closest("[data-integration-version-history]");
  const button = statusButton || historyButton;
  const notice = $("#integration-version-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/integration-versions/" + encodeURIComponent(button.dataset.integrationVersionId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.integrationVersionStatus }) });
      await loadIntegrationVersions();
    } else {
      const data = await api("/api/integration-versions/" + encodeURIComponent(button.dataset.integrationVersionHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Version history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this record.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The version record could not be updated.";
    button.disabled = false;
  }
});
const loadRiskIndicators = async () => {
  const notice = $("#risk-indicators-notice"); const list = $("#risk-indicators-list"); const summary = $("#risk-indicators-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/analytics/risk-indicators");
    const indicators = Array.isArray(data.indicators) ? data.indicators : [];
    const active = Number(data.active_indicator_count || 0);
    notice.hidden = active === 0;
    notice.textContent = active ? active + " active risk indicator" + (active === 1 ? "" : "s") + " — review the registers below." : "";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + active + ' active of ' + indicators.length + ' indicators</strong><small>generated ' + escapeHtml(String(data.generated_at || "")) + '</small></div></article>';
    list.innerHTML = indicators.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.label || item.key || "")) + ' · ' + escapeHtml(String(item.count)) + '</strong><small>' + escapeHtml(String(item.severity || "clear")) + ' · source: ' + escapeHtml(String(item.source || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No risk indicators configured.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The risk indicator overview could not be loaded.";
  }
};
const loadBenchmarks = async () => {
  const notice = $("#performance-benchmark-notice"); const list = $("#performance-benchmark-list"); const summary = $("#performance-benchmark-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/performance-benchmarks?limit=100");
    const totals = data.totals || { record_count: 0, improved: 0, regressed: 0, unchanged: 0 };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No benchmark records yet. Record the first benchmark above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.record_count + ' record' + (totals.record_count === 1 ? "" : "s") + ' in view</strong><small>improved ' + totals.improved + ' · regressed ' + totals.regressed + ' · unchanged ' + totals.unchanged + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const verdict = String(item.verdict || "unchanged");
      const arrow = verdict === "improved" ? "▲" : verdict === "regressed" ? "▼" : "•";
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.benchmark_key || "")) + ' ' + arrow + ' ' + escapeHtml(verdict) + '</strong><small>' + escapeHtml(String(item.baseline_value)) + ' → ' + escapeHtml(String(item.observed_value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + ' (Δ ' + escapeHtml(String(item.delta)) + ') · ' + escapeHtml(String(item.benchmark_period || "")) + (item.subject_label ? ' · ' + escapeHtml(String(item.subject_label)) : '') + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div></article>';
    }).join("") || '<p class="integration-empty">No benchmark records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The benchmark register could not be loaded.";
  }
};
$("#performance-benchmark-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#performance-benchmark-notice");
  button.disabled = true;
  try {
    await api("/api/performance-benchmarks", { method: "POST", body: JSON.stringify({ benchmark_key: data.benchmark_key, subject_label: data.subject_label, baseline_value: data.baseline_value, observed_value: data.observed_value, higher_is_better: data.higher_is_better, unit: data.unit, benchmark_period: data.benchmark_period }) });
    form.reset();
    notice.hidden = true;
    await loadBenchmarks();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The benchmark record could not be recorded.";
  } finally { button.disabled = false; }
});
const loadResourceUtilization = async () => {
  const notice = $("#resource-utilization-notice"); const list = $("#resource-utilization-list"); const summary = $("#resource-utilization-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/analytics/resource-utilization");
    const resources = data.resources || { total: 0, by_resource_type: [] };
    const utilization = Array.isArray(data.utilization) ? data.utilization : [];
    const providerUsage = Array.isArray(data.provider_usage) ? data.provider_usage : [];
    notice.hidden = true;
    const typeText = resources.by_resource_type.map((row) => escapeHtml(row.resource_type) + " (" + row.count + ")").join(" · ") || "none";
    const usageText = providerUsage.map((row) => escapeHtml(row.provider_key) + ": " + escapeHtml(String(row.total_value))).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + resources.total + ' inventoried resource' + (resources.total === 1 ? "" : "s") + '</strong><small>by type: ' + typeText + '</small></div></article><article class="integration-row"><div><strong>Provider usage totals</strong><small>' + usageText + '</small></div></article>';
    list.innerHTML = utilization.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.display_name || item.resource_id || "")) + ' · ' + escapeHtml(String(item.metric_key || "")) + '</strong><small>' + escapeHtml(String(item.used_value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + (item.total_value !== null && item.total_value !== undefined ? ' / ' + escapeHtml(String(item.total_value)) : ' (unlimited)') + (item.utilization_percent !== null && item.utilization_percent !== undefined ? ' · ' + escapeHtml(String(item.utilization_percent)) + '% used' : '') + (item.above_threshold ? ' · ABOVE THRESHOLD' : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No capacity utilization recorded yet. Record capacity observations in Integrations.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The resource utilization overview could not be loaded.";
  }
};
const CUSTOM_REPORT_ACTIONS = {
  active: [["paused", "Pause"]],
  paused: [["active", "Activate"]]
};
const loadCustomReports = async () => {
  const notice = $("#custom-report-notice"); const list = $("#custom-report-list"); const summary = $("#custom-report-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/custom-reports?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.definitions) ? data.definitions : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No custom reports defined yet. Define the first report above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' report' + (counts.total === 1 ? "" : "s") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (CUSTOM_REPORT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-custom-report-status="' + escapeHtml(next) + '" data-custom-report-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-custom-report-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.name || "")) + ' · ' + escapeHtml(String(item.report_key || "")) + '</strong><small>' + escapeHtml(status) + (item.schedule_hint ? ' · ' + escapeHtml(String(item.schedule_hint)) : '') + (item.description ? ' · ' + escapeHtml(String(item.description)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No custom reports defined yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The custom report register could not be loaded.";
  }
};
$("#custom-report-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#custom-report-notice");
  button.disabled = true;
  try {
    await api("/api/custom-reports", { method: "POST", body: JSON.stringify({ name: data.name, report_key: data.report_key, description: data.description, schedule_hint: data.schedule_hint }) });
    form.reset();
    notice.hidden = true;
    await loadCustomReports();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The custom report could not be recorded.";
  } finally { button.disabled = false; }
});
$("#custom-report-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-custom-report-status]");
  const historyButton = event.target.closest("[data-custom-report-history]");
  const button = statusButton || historyButton;
  const notice = $("#custom-report-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/custom-reports/" + encodeURIComponent(button.dataset.customReportId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.customReportStatus }) });
      await loadCustomReports();
    } else {
      const data = await api("/api/custom-reports/" + encodeURIComponent(button.dataset.customReportHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Report history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this report.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The custom report could not be updated.";
    button.disabled = false;
  }
});
const loadApplicationPerformance = async () => {
  const notice = $("#application-performance-notice"); const list = $("#application-performance-list"); const summary = $("#application-performance-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/application-performance?limit=100");
    const totals = data.totals || { observation_count: 0, by_service: [] };
    const items = Array.isArray(data.observations) ? data.observations : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No performance observations recorded yet. Record the first observation above."; }
    const serviceText = totals.by_service.map((row) => escapeHtml(row.service_name) + ": avg " + (row.average_value !== null && row.average_value !== undefined ? escapeHtml(String(row.average_value)) : "n/a") + " (" + row.observation_count + ")").join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + totals.observation_count + ' observation' + (totals.observation_count === 1 ? "" : "s") + ' in view</strong><small>by service: ' + serviceText + '</small></div></article>';
    list.innerHTML = items.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.service_name || "")) + (item.endpoint ? ' ' + escapeHtml(String(item.endpoint)) : '') + ' · ' + escapeHtml(String(item.metric || "latency")) + '</strong><small>' + escapeHtml(String(item.value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + ' · ' + escapeHtml(String(item.observation_period || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · ' + escapeHtml(String(item.recorded_at || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No performance observations recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The application performance register could not be loaded.";
  }
};
$("#application-performance-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#application-performance-notice");
  button.disabled = true;
  try {
    await api("/api/application-performance", { method: "POST", body: JSON.stringify({ service_name: data.service_name, endpoint: data.endpoint, metric: data.metric, value: data.value, unit: data.unit, observation_period: data.observation_period }) });
    form.reset();
    notice.hidden = true;
    await loadApplicationPerformance();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The performance observation could not be recorded.";
  } finally { button.disabled = false; }
});
const INFRASTRUCTURE_WATCH_ACTIONS = {
  active: [["paused", "Pause"]],
  paused: [["active", "Activate"]]
};
const loadInfrastructureWatches = async () => {
  const notice = $("#infrastructure-watch-notice"); const list = $("#infrastructure-watch-list"); const summary = $("#infrastructure-watch-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/infrastructure/watches?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.entries) ? data.entries : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No infrastructure watches registered yet. Add the first watch above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' watch' + (counts.total === 1 ? "" : "es") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (INFRASTRUCTURE_WATCH_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-infrastructure-watch-status="' + escapeHtml(next) + '" data-infrastructure-watch-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-infrastructure-watch-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.watch_label || "")) + ' · ' + escapeHtml(String(item.expected_severity || "normal")) + '</strong><small>' + escapeHtml(status) + (item.resource_name ? ' · resource: ' + escapeHtml(String(item.resource_name)) : (item.resource_id ? ' · resource: ' + escapeHtml(String(item.resource_id)) : ' · unlinked')) + (item.watch_reason ? ' · ' + escapeHtml(String(item.watch_reason)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No infrastructure watches registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The infrastructure watch register could not be loaded.";
  }
};
$("#infrastructure-watch-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#infrastructure-watch-notice");
  button.disabled = true;
  try {
    await api("/api/infrastructure/watches", { method: "POST", body: JSON.stringify({ watch_label: data.watch_label, resource_id: data.resource_id, expected_severity: data.expected_severity, watch_reason: data.watch_reason }) });
    form.reset();
    notice.hidden = true;
    await loadInfrastructureWatches();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The watch entry could not be recorded.";
  } finally { button.disabled = false; }
});
$("#infrastructure-watch-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-infrastructure-watch-status]");
  const historyButton = event.target.closest("[data-infrastructure-watch-history]");
  const button = statusButton || historyButton;
  const notice = $("#infrastructure-watch-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/infrastructure/watches/" + encodeURIComponent(button.dataset.infrastructureWatchId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.infrastructureWatchStatus }) });
      await loadInfrastructureWatches();
    } else {
      const data = await api("/api/infrastructure/watches/" + encodeURIComponent(button.dataset.infrastructureWatchHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Watch history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this watch.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The watch entry could not be updated.";
    button.disabled = false;
  }
});
const ERROR_TRACKING_ACTIONS = {
  open: [["acknowledged", "Acknowledge"], ["resolved", "Resolve"]],
  acknowledged: [["open", "Reopen"], ["resolved", "Resolve"]],
  resolved: [["open", "Reopen"]]
};
const loadErrorTracking = async () => {
  const notice = $("#error-tracking-notice"); const list = $("#error-tracking-list"); const summary = $("#error-tracking-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/error-tracking?limit=50");
    const counts = data.counts || { total: 0, total_occurrences: 0, by_status: {} };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No error records yet. Record the first error above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' record' + (counts.total === 1 ? "" : "s") + ' · ' + counts.total_occurrences + ' occurrence' + (counts.total_occurrences === 1 ? "" : "s") + '</strong><small>open ' + (counts.by_status.open || 0) + ' · acknowledged ' + (counts.by_status.acknowledged || 0) + ' · resolved ' + (counts.by_status.resolved || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "open");
      const actions = (ERROR_TRACKING_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-error-tracking-status="' + escapeHtml(next) + '" data-error-tracking-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-error-tracking-recurrence="' + id + '">+1 occurrence</button>'
        + '<button class="mini-button" type="button" data-error-tracking-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.error_type || "")) + ' · ' + escapeHtml(String(item.severity || "medium")) + ' · ×' + escapeHtml(String(item.occurrence_count || 1)) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.source || "")) + (item.message ? ' · ' + escapeHtml(String(item.message)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No error records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The error tracking register could not be loaded.";
  }
};
$("#error-tracking-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#error-tracking-notice");
  button.disabled = true;
  try {
    await api("/api/error-tracking", { method: "POST", body: JSON.stringify({ source: data.source, error_type: data.error_type, severity: data.severity, message: data.message }) });
    form.reset();
    notice.hidden = true;
    await loadErrorTracking();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The error record could not be recorded.";
  } finally { button.disabled = false; }
});
$("#error-tracking-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-error-tracking-status]");
  const recurrenceButton = event.target.closest("[data-error-tracking-recurrence]");
  const historyButton = event.target.closest("[data-error-tracking-history]");
  const button = statusButton || recurrenceButton || historyButton;
  const notice = $("#error-tracking-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/error-tracking/" + encodeURIComponent(button.dataset.errorTrackingId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.errorTrackingStatus }) });
      await loadErrorTracking();
    } else if (recurrenceButton) {
      await api("/api/error-tracking/" + encodeURIComponent(button.dataset.errorTrackingRecurrence) + "/recurrence", { method: "POST" });
      await loadErrorTracking();
    } else {
      const data = await api("/api/error-tracking/" + encodeURIComponent(button.dataset.errorTrackingHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Error history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this error.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The error record could not be updated.";
    button.disabled = false;
  }
});
const ROOT_CAUSE_ACTIONS = {
  investigating: [["identified", "Mark identified"], ["mitigated", "Mark mitigated"], ["closed", "Close"]],
  identified: [["investigating", "Reopen"], ["mitigated", "Mark mitigated"], ["closed", "Close"]],
  mitigated: [["identified", "Revisit"], ["closed", "Close"]],
  closed: [["investigating", "Reopen"]]
};
const loadRootCauseInvestigations = async () => {
  const notice = $("#root-cause-notice"); const list = $("#root-cause-list"); const summary = $("#root-cause-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/root-cause-investigations?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.cases) ? data.cases : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No investigation cases yet. Open the first investigation above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' case' + (counts.total === 1 ? "" : "s") + '</strong><small>investigating ' + (counts.by_status.investigating || 0) + ' · identified ' + (counts.by_status.identified || 0) + ' · mitigated ' + (counts.by_status.mitigated || 0) + ' · closed ' + (counts.by_status.closed || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.investigation_status || "investigating");
      const actions = (ROOT_CAUSE_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-root-cause-status="' + escapeHtml(next) + '" data-root-cause-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-root-cause-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + '</strong><small>' + escapeHtml(status) + (item.linked_error_type ? ' · linked: ' + escapeHtml(String(item.linked_error_type)) : (item.error_id ? ' · linked: ' + escapeHtml(String(item.error_id)) : '')) + (item.summary ? ' · ' + escapeHtml(String(item.summary)) : '') + (item.corrective_action ? ' · corrective: ' + escapeHtml(String(item.corrective_action)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No investigation cases yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The investigation register could not be loaded.";
  }
};
$("#root-cause-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#root-cause-notice");
  button.disabled = true;
  try {
    await api("/api/root-cause-investigations", { method: "POST", body: JSON.stringify({ title: data.title, error_id: data.error_id, summary: data.summary }) });
    form.reset();
    notice.hidden = true;
    await loadRootCauseInvestigations();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The investigation case could not be recorded.";
  } finally { button.disabled = false; }
});
$("#root-cause-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-root-cause-status]");
  const historyButton = event.target.closest("[data-root-cause-history]");
  const button = statusButton || historyButton;
  const notice = $("#root-cause-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/root-cause-investigations/" + encodeURIComponent(button.dataset.rootCauseId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.rootCauseStatus }) });
      await loadRootCauseInvestigations();
    } else {
      const data = await api("/api/root-cause-investigations/" + encodeURIComponent(button.dataset.rootCauseHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Investigation history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this investigation.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The investigation could not be updated.";
    button.disabled = false;
  }
});
const RELIABILITY_OBJECTIVE_ACTIONS = {
  active: [["paused", "Pause"], ["retired", "Retire"]],
  paused: [["active", "Activate"], ["retired", "Retire"]],
  retired: [["active", "Reactivate"]]
};
const loadReliabilityObjectives = async () => {
  const notice = $("#reliability-objective-notice"); const list = $("#reliability-objective-list"); const summary = $("#reliability-objective-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/reliability-objectives?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.objectives) ? data.objectives : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No reliability objectives registered yet. Register the first objective above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' objective' + (counts.total === 1 ? "" : "s") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (RELIABILITY_OBJECTIVE_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-reliability-objective-status="' + escapeHtml(next) + '" data-reliability-objective-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-reliability-objective-history="' + id + '">History</button>';
      const comparison = String(item.comparison || "at_least") === "at_least" ? "≥" : String(item.comparison) === "at_most" ? "≤" : "=";
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + ' · ' + escapeHtml(String(item.target_metric || "")) + ' ' + comparison + ' ' + escapeHtml(String(item.target_value)) + (item.unit ? ' ' + escapeHtml(String(item.unit)) : '') + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.objective_key || "")) + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No reliability objectives registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The reliability objective register could not be loaded.";
  }
};
$("#reliability-objective-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#reliability-objective-notice");
  button.disabled = true;
  try {
    await api("/api/reliability-objectives", { method: "POST", body: JSON.stringify({ objective_key: data.objective_key, title: data.title, target_metric: data.target_metric, target_value: data.target_value, comparison: data.comparison, unit: data.unit }) });
    form.reset();
    notice.hidden = true;
    await loadReliabilityObjectives();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The reliability objective could not be recorded.";
  } finally { button.disabled = false; }
});
$("#reliability-objective-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-reliability-objective-status]");
  const historyButton = event.target.closest("[data-reliability-objective-history]");
  const button = statusButton || historyButton;
  const notice = $("#reliability-objective-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/reliability-objectives/" + encodeURIComponent(button.dataset.reliabilityObjectiveId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.reliabilityObjectiveStatus }) });
      await loadReliabilityObjectives();
    } else {
      const data = await api("/api/reliability-objectives/" + encodeURIComponent(button.dataset.reliabilityObjectiveHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Objective history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this objective.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The reliability objective could not be updated.";
    button.disabled = false;
  }
});
const REGRESSION_ALERT_ACTIONS = {
  detected: [["confirmed", "Confirm"], ["false_positive", "False positive"], ["resolved", "Resolve"]],
  confirmed: [["resolved", "Resolve"], ["detected", "Reopen"]],
  false_positive: [["detected", "Reopen"]],
  resolved: [["detected", "Reopen"]]
};
const loadRegressionAlerts = async () => {
  const notice = $("#regression-alert-notice"); const list = $("#regression-alert-list"); const summary = $("#regression-alert-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/regression-alerts?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.alerts) ? data.alerts : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No regression alerts raised yet. Raise the first alert above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' alert' + (counts.total === 1 ? "" : "s") + '</strong><small>detected ' + (counts.by_status.detected || 0) + ' · confirmed ' + (counts.by_status.confirmed || 0) + ' · false positive ' + (counts.by_status.false_positive || 0) + ' · resolved ' + (counts.by_status.resolved || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.alert_status || "detected");
      const actions = (REGRESSION_ALERT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-regression-alert-status="' + escapeHtml(next) + '" data-regression-alert-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-regression-alert-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.alert_title || "")) + ' · ' + escapeHtml(String(item.benchmark_key || "")) + '</strong><small>' + escapeHtml(status) + (item.observed_delta !== null && item.observed_delta !== undefined ? ' · Δ ' + escapeHtml(String(item.observed_delta)) : '') + (item.baseline_ref ? ' · baseline: ' + escapeHtml(String(item.baseline_ref)) : '') + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No regression alerts raised yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The regression alert register could not be loaded.";
  }
};
$("#regression-alert-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#regression-alert-notice");
  button.disabled = true;
  try {
    await api("/api/regression-alerts", { method: "POST", body: JSON.stringify({ benchmark_key: data.benchmark_key, alert_title: data.alert_title, observed_delta: data.observed_delta, baseline_ref: data.baseline_ref, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadRegressionAlerts();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The regression alert could not be recorded.";
  } finally { button.disabled = false; }
});
$("#regression-alert-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-regression-alert-status]");
  const historyButton = event.target.closest("[data-regression-alert-history]");
  const button = statusButton || historyButton;
  const notice = $("#regression-alert-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/regression-alerts/" + encodeURIComponent(button.dataset.regressionAlertId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.regressionAlertStatus }) });
      await loadRegressionAlerts();
    } else {
      const data = await api("/api/regression-alerts/" + encodeURIComponent(button.dataset.regressionAlertHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Alert history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this alert.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The regression alert could not be updated.";
    button.disabled = false;
  }
});
const POST_RELEASE_ACTIONS = {
  pending: [["passed", "Pass"], ["failed", "Fail"], ["skipped", "Skip"]],
  passed: [["pending", "Reopen"], ["failed", "Fail"]],
  failed: [["pending", "Reopen"], ["passed", "Pass"]],
  skipped: [["pending", "Reopen"]]
};
const loadPostReleaseVerifications = async () => {
  const notice = $("#post-release-verification-notice"); const list = $("#post-release-verification-list"); const summary = $("#post-release-verification-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/post-release-verifications?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.verifications) ? data.verifications : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No verification checks recorded yet. Add the first check above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' check' + (counts.total === 1 ? "" : "s") + '</strong><small>pending ' + (counts.by_status.pending || 0) + ' · passed ' + (counts.by_status.passed || 0) + ' · failed ' + (counts.by_status.failed || 0) + ' · skipped ' + (counts.by_status.skipped || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.verification_status || "pending");
      const actions = (POST_RELEASE_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-post-release-status="' + escapeHtml(next) + '" data-post-release-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-post-release-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.check_item || "")) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.release_ref || "")) + (item.expected_result ? ' · expected: ' + escapeHtml(String(item.expected_result)) : '') + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No verification checks recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The post-release verification register could not be loaded.";
  }
};
$("#post-release-verification-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#post-release-verification-notice");
  button.disabled = true;
  try {
    await api("/api/post-release-verifications", { method: "POST", body: JSON.stringify({ release_ref: data.release_ref, check_item: data.check_item, expected_result: data.expected_result }) });
    form.reset();
    notice.hidden = true;
    await loadPostReleaseVerifications();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The verification item could not be recorded.";
  } finally { button.disabled = false; }
});
$("#post-release-verification-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-post-release-status]");
  const historyButton = event.target.closest("[data-post-release-history]");
  const button = statusButton || historyButton;
  const notice = $("#post-release-verification-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/post-release-verifications/" + encodeURIComponent(button.dataset.postReleaseId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.postReleaseStatus }) });
      await loadPostReleaseVerifications();
    } else {
      const data = await api("/api/post-release-verifications/" + encodeURIComponent(button.dataset.postReleaseHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Verification history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this check.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The verification could not be updated.";
    button.disabled = false;
  }
});
const RETENTION_POLICY_ACTIONS = {
  active: [["paused", "Pause"], ["retired", "Retire"]],
  paused: [["active", "Activate"], ["retired", "Retire"]],
  retired: [["active", "Reactivate"]]
};
const loadRetentionPolicies = async () => {
  const notice = $("#retention-policy-notice"); const list = $("#retention-policy-list"); const summary = $("#retention-policy-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/retention-policies?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.policies) ? data.policies : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No retention policies registered yet. Register the first policy above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' polic' + (counts.total === 1 ? "y" : "ies") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (RETENTION_POLICY_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-retention-policy-status="' + escapeHtml(next) + '" data-retention-policy-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-retention-policy-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.policy_key || "")) + ' · ' + escapeHtml(String(item.data_domain || "")) + ' · ' + escapeHtml(String(item.retention_days)) + ' days · ' + escapeHtml(String(item.retention_action || "retain")) + '</strong><small>' + escapeHtml(status) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No retention policies registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The retention policy register could not be loaded.";
  }
};
$("#retention-policy-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#retention-policy-notice");
  button.disabled = true;
  try {
    await api("/api/retention-policies", { method: "POST", body: JSON.stringify({ policy_key: data.policy_key, data_domain: data.data_domain, retention_days: data.retention_days, retention_action: data.retention_action, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadRetentionPolicies();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The retention policy could not be recorded.";
  } finally { button.disabled = false; }
});
$("#retention-policy-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-retention-policy-status]");
  const historyButton = event.target.closest("[data-retention-policy-history]");
  const button = statusButton || historyButton;
  const notice = $("#retention-policy-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/retention-policies/" + encodeURIComponent(button.dataset.retentionPolicyId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.retentionPolicyStatus }) });
      await loadRetentionPolicies();
    } else {
      const data = await api("/api/retention-policies/" + encodeURIComponent(button.dataset.retentionPolicyHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Policy history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this policy.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The retention policy could not be updated.";
    button.disabled = false;
  }
});
const RELEASE_READINESS_ACTIONS = {
  pending: [["met", "Mark met"], ["unmet", "Mark unmet"], ["not_applicable", "Not applicable"]],
  met: [["unmet", "Mark unmet"], ["pending", "Reopen"]],
  unmet: [["met", "Mark met"], ["pending", "Reopen"]],
  not_applicable: [["pending", "Reopen"]]
};
const loadReleaseReadiness = async () => {
  const notice = $("#release-readiness-notice"); const list = $("#release-readiness-list"); const summary = $("#release-readiness-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/release-readiness?limit=100");
    const criteria = Array.isArray(data.criteria) ? data.criteria : [];
    const readiness = Array.isArray(data.readiness) ? data.readiness : [];
    if (criteria.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No readiness criteria recorded yet. Add the first criterion above."; }
    const verdictText = readiness.map((row) => escapeHtml(row.release_ref) + ": " + escapeHtml(row.verdict) + " (" + row.required_met + "/" + row.required_total + " required met)").join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + criteria.length + ' criterion' + (criteria.length === 1 ? "" : "s") + ' · ' + readiness.length + ' release' + (readiness.length === 1 ? "" : "s") + '</strong><small>' + verdictText + '</small></div></article>';
    list.innerHTML = criteria.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.criterion_status || "pending");
      const actions = (RELEASE_READINESS_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-release-readiness-status="' + escapeHtml(next) + '" data-release-readiness-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-release-readiness-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.criterion_label || item.criterion_key || "")) + ' · ' + escapeHtml(String(item.category || "quality")) + (Number(item.required) === 1 ? ' · required' : ' · optional') + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.release_ref || "")) + ' · ' + escapeHtml(String(item.criterion_key || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No readiness criteria recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The release readiness register could not be loaded.";
  }
};
$("#release-readiness-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#release-readiness-notice");
  button.disabled = true;
  try {
    await api("/api/release-readiness", { method: "POST", body: JSON.stringify({ release_ref: data.release_ref, criterion_key: data.criterion_key, criterion_label: data.criterion_label, category: data.category, required: data.required, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadReleaseReadiness();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The readiness criterion could not be recorded.";
  } finally { button.disabled = false; }
});
$("#release-readiness-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-release-readiness-status]");
  const historyButton = event.target.closest("[data-release-readiness-history]");
  const button = statusButton || historyButton;
  const notice = $("#release-readiness-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/release-readiness/" + encodeURIComponent(button.dataset.releaseReadinessId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.releaseReadinessStatus }) });
      await loadReleaseReadiness();
    } else {
      const data = await api("/api/release-readiness/" + encodeURIComponent(button.dataset.releaseReadinessHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Criterion history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this criterion.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The criterion could not be updated.";
    button.disabled = false;
  }
});
const loadDeploymentHistory = async () => {
  const notice = $("#deployment-history-notice"); const list = $("#deployment-history-list"); const summary = $("#deployment-history-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/release-deployments?limit=100");
    const entries = Array.isArray(data.entries) ? data.entries : [];
    const latest = Array.isArray(data.latest_by_release) ? data.latest_by_release : [];
    if (entries.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No deployment history recorded yet. Record the first entry above."; }
    const latestText = latest.map((row) => escapeHtml(row.release_ref) + " @ " + escapeHtml(row.environment) + ": " + escapeHtml(row.outcome)).join(" · ") || "none";
    summary.innerHTML = '<article class="integration-row"><div><strong>' + entries.length + ' entr' + (entries.length === 1 ? "y" : "ies") + ' · latest per release</strong><small>' + latestText + '</small></div></article>';
    list.innerHTML = entries.map((item) => '<article class="integration-row"><div><strong>' + escapeHtml(String(item.release_ref || "")) + ' @ ' + escapeHtml(String(item.environment || "")) + ' · ' + escapeHtml(String(item.outcome || "")) + '</strong><small>' + escapeHtml(String(item.recorded_at || "")) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · by ' + escapeHtml(String(item.recorded_by || "")) + '</small></div></article>').join("") || '<p class="integration-empty">No deployment history recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The deployment history could not be loaded.";
  }
};
$("#deployment-history-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#deployment-history-notice");
  button.disabled = true;
  try {
    await api("/api/release-deployments", { method: "POST", body: JSON.stringify({ release_ref: data.release_ref, environment: data.environment, outcome: data.outcome, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadDeploymentHistory();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The deployment history entry could not be recorded.";
  } finally { button.disabled = false; }
});
const POST_DEPLOYMENT_ACTIONS = {
  pending_review: [["healthy", "Mark healthy"], ["degraded", "Mark degraded"], ["incident", "Mark incident"]],
  healthy: [["degraded", "Mark degraded"], ["incident", "Mark incident"], ["pending_review", "Reopen review"]],
  degraded: [["healthy", "Mark healthy"], ["incident", "Mark incident"], ["pending_review", "Reopen review"]],
  incident: [["healthy", "Mark healthy"], ["degraded", "Mark degraded"], ["pending_review", "Reopen review"]]
};
const loadPostDeploymentAssessments = async () => {
  const notice = $("#post-deployment-assessment-notice"); const list = $("#post-deployment-assessment-list"); const summary = $("#post-deployment-assessment-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/post-deployment-assessments?limit=50");
    const counts = data.counts || { total: 0, by_status: {}, follow_up_required: 0 };
    const items = Array.isArray(data.assessments) ? data.assessments : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No post-deployment assessments recorded yet. Record the first assessment above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' assessment' + (counts.total === 1 ? "" : "s") + ' · ' + (counts.follow_up_required || 0) + ' needing follow-up</strong><small>pending ' + (counts.by_status.pending_review || 0) + ' · healthy ' + (counts.by_status.healthy || 0) + ' · degraded ' + (counts.by_status.degraded || 0) + ' · incident ' + (counts.by_status.incident || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.assessment_status || "pending_review");
      const actions = (POST_DEPLOYMENT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-post-deployment-status="' + escapeHtml(next) + '" data-post-deployment-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-post-deployment-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.release_ref || "")) + ' @ ' + escapeHtml(String(item.environment || "")) + (Number(item.follow_up_required) === 1 ? ' · FOLLOW-UP' : '') + '</strong><small>' + escapeHtml(status) + (item.findings ? ' · ' + escapeHtml(String(item.findings)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No post-deployment assessments recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The post-deployment assessment register could not be loaded.";
  }
};
$("#post-deployment-assessment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#post-deployment-assessment-notice");
  button.disabled = true;
  try {
    await api("/api/post-deployment-assessments", { method: "POST", body: JSON.stringify({ release_ref: data.release_ref, environment: data.environment, findings: data.findings, follow_up_required: data.follow_up_required }) });
    form.reset();
    notice.hidden = true;
    await loadPostDeploymentAssessments();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The assessment could not be recorded.";
  } finally { button.disabled = false; }
});
$("#post-deployment-assessment-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-post-deployment-status]");
  const historyButton = event.target.closest("[data-post-deployment-history]");
  const button = statusButton || historyButton;
  const notice = $("#post-deployment-assessment-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/post-deployment-assessments/" + encodeURIComponent(button.dataset.postDeploymentId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.postDeploymentStatus }) });
      await loadPostDeploymentAssessments();
    } else {
      const data = await api("/api/post-deployment-assessments/" + encodeURIComponent(button.dataset.postDeploymentHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Assessment history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this assessment.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The assessment could not be updated.";
    button.disabled = false;
  }
});
const RECOVERY_PLAN_ACTIONS = {
  draft: [["active", "Activate"], ["retired", "Retire"]],
  active: [["superseded", "Supersede"], ["retired", "Retire"]],
  superseded: [["active", "Reactivate"], ["retired", "Retire"]],
  retired: [["draft", "Reopen as draft"]]
};
const loadRecoveryPlans = async () => {
  const notice = $("#recovery-plan-notice"); const list = $("#recovery-plan-list"); const summary = $("#recovery-plan-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/recovery-plans?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.plans) ? data.plans : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No recovery plans registered yet. Register the first plan above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' plan' + (counts.total === 1 ? "" : "s") + '</strong><small>draft ' + (counts.by_status.draft || 0) + ' · active ' + (counts.by_status.active || 0) + ' · superseded ' + (counts.by_status.superseded || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "draft");
      const actions = (RECOVERY_PLAN_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-recovery-plan-status="' + escapeHtml(next) + '" data-recovery-plan-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-recovery-plan-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.plan_key || "")) + (item.target_recovery_time ? ' · RTO: ' + escapeHtml(String(item.target_recovery_time)) : '') + (item.target_data_loss ? ' · RPO: ' + escapeHtml(String(item.target_data_loss)) : '') + (item.scope ? ' · ' + escapeHtml(String(item.scope)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No recovery plans registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery plan register could not be loaded.";
  }
};
$("#recovery-plan-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#recovery-plan-notice");
  button.disabled = true;
  try {
    await api("/api/recovery-plans", { method: "POST", body: JSON.stringify({ plan_key: data.plan_key, title: data.title, scope: data.scope, target_recovery_time: data.target_recovery_time, target_data_loss: data.target_data_loss }) });
    form.reset();
    notice.hidden = true;
    await loadRecoveryPlans();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery plan could not be recorded.";
  } finally { button.disabled = false; }
});
$("#recovery-plan-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-recovery-plan-status]");
  const historyButton = event.target.closest("[data-recovery-plan-history]");
  const button = statusButton || historyButton;
  const notice = $("#recovery-plan-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/recovery-plans/" + encodeURIComponent(button.dataset.recoveryPlanId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.recoveryPlanStatus }) });
      await loadRecoveryPlans();
    } else {
      const data = await api("/api/recovery-plans/" + encodeURIComponent(button.dataset.recoveryPlanHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Plan history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this plan.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The recovery plan could not be updated.";
    button.disabled = false;
  }
});
const BUSINESS_CONTINUITY_ACTIONS = {
  draft: [["approved", "Approve"], ["retired", "Retire"]],
  approved: [["retired", "Retire"]],
  retired: [["draft", "Reopen as draft"]]
};
const loadBusinessContinuityPlans = async () => {
  const notice = $("#business-continuity-notice"); const list = $("#business-continuity-list"); const summary = $("#business-continuity-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/business-continuity-plans?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.plans) ? data.plans : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No business continuity plans registered yet. Register the first plan above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' plan' + (counts.total === 1 ? "" : "s") + '</strong><small>draft ' + (counts.by_status.draft || 0) + ' · approved ' + (counts.by_status.approved || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "draft");
      const actions = (BUSINESS_CONTINUITY_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-business-continuity-status="' + escapeHtml(next) + '" data-business-continuity-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-business-continuity-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.plan_key || "")) + (item.coverage_period ? ' · ' + escapeHtml(String(item.coverage_period)) : '') + (item.objectives ? ' · ' + escapeHtml(String(item.objectives)) : '') + (item.strategy_notes ? ' · ' + escapeHtml(String(item.strategy_notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No business continuity plans registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The business continuity plan register could not be loaded.";
  }
};
$("#business-continuity-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#business-continuity-notice");
  button.disabled = true;
  try {
    await api("/api/business-continuity-plans", { method: "POST", body: JSON.stringify({ plan_key: data.plan_key, title: data.title, coverage_period: data.coverage_period, objectives: data.objectives, strategy_notes: data.strategy_notes }) });
    form.reset();
    notice.hidden = true;
    await loadBusinessContinuityPlans();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The business continuity plan could not be recorded.";
  } finally { button.disabled = false; }
});
$("#business-continuity-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-business-continuity-status]");
  const historyButton = event.target.closest("[data-business-continuity-history]");
  const button = statusButton || historyButton;
  const notice = $("#business-continuity-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/business-continuity-plans/" + encodeURIComponent(button.dataset.businessContinuityId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.businessContinuityStatus }) });
      await loadBusinessContinuityPlans();
    } else {
      const data = await api("/api/business-continuity-plans/" + encodeURIComponent(button.dataset.businessContinuityHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Plan history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this plan.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The business continuity plan could not be updated.";
    button.disabled = false;
  }
});
const CRITICAL_RESOURCE_ACTIONS = {
  draft: [["active", "Activate"], ["retired", "Retire"]],
  active: [["retired", "Retire"]],
  retired: [["draft", "Reopen as draft"]]
};
const loadCriticalResourcePriorities = async () => {
  const notice = $("#critical-resource-priority-notice"); const list = $("#critical-resource-priority-list"); const summary = $("#critical-resource-priority-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/critical-resource-priorities?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.priorities) ? data.priorities : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No critical resource priorities registered yet. Add the first priority above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' priorit' + (counts.total === 1 ? "y" : "ies") + '</strong><small>draft ' + (counts.by_status.draft || 0) + ' · active ' + (counts.by_status.active || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "draft");
      const actions = (CRITICAL_RESOURCE_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-critical-resource-status="' + escapeHtml(next) + '" data-critical-resource-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-critical-resource-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>Tier ' + escapeHtml(String(item.priority_tier || "")) + ' · ' + escapeHtml(String(item.resource_label || "")) + '</strong><small>' + escapeHtml(status) + (item.resource_name ? ' · resource: ' + escapeHtml(String(item.resource_name)) : (item.resource_id ? ' · resource: ' + escapeHtml(String(item.resource_id)) : ' · unlinked')) + (item.criticality_rationale ? ' · ' + escapeHtml(String(item.criticality_rationale)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No critical resource priorities registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The critical resource priority register could not be loaded.";
  }
};
$("#critical-resource-priority-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#critical-resource-priority-notice");
  button.disabled = true;
  try {
    await api("/api/critical-resource-priorities", { method: "POST", body: JSON.stringify({ resource_label: data.resource_label, resource_id: data.resource_id, priority_tier: data.priority_tier, criticality_rationale: data.criticality_rationale }) });
    form.reset();
    notice.hidden = true;
    await loadCriticalResourcePriorities();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The priority entry could not be recorded.";
  } finally { button.disabled = false; }
});
$("#critical-resource-priority-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-critical-resource-status]");
  const historyButton = event.target.closest("[data-critical-resource-history]");
  const button = statusButton || historyButton;
  const notice = $("#critical-resource-priority-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/critical-resource-priorities/" + encodeURIComponent(button.dataset.criticalResourceId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.criticalResourceStatus }) });
      await loadCriticalResourcePriorities();
    } else {
      const data = await api("/api/critical-resource-priorities/" + encodeURIComponent(button.dataset.criticalResourceHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Priority history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this priority.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The priority entry could not be updated.";
    button.disabled = false;
  }
});
const INCIDENT_RECOVERY_ACTIONS = {
  assessment: [["stabilization", "Stabilize"], ["recovery", "Recover"], ["closed", "Close"]],
  stabilization: [["assessment", "Back to assessment"], ["recovery", "Recover"], ["closed", "Close"]],
  recovery: [["validation", "Validate"], ["stabilization", "Back to stabilization"], ["closed", "Close"]],
  validation: [["recovery", "Back to recovery"], ["closed", "Close"]],
  closed: [["assessment", "Reopen"]]
};
const loadIncidentRecoveryCoordination = async () => {
  const notice = $("#incident-recovery-notice"); const list = $("#incident-recovery-list"); const summary = $("#incident-recovery-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/incident-recovery-coordination?limit=50");
    const counts = data.counts || { total: 0, by_phase: {} };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No recovery coordination records yet. Open the first coordination above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' record' + (counts.total === 1 ? "" : "s") + '</strong><small>assessment ' + (counts.by_phase.assessment || 0) + ' · stabilization ' + (counts.by_phase.stabilization || 0) + ' · recovery ' + (counts.by_phase.recovery || 0) + ' · validation ' + (counts.by_phase.validation || 0) + ' · closed ' + (counts.by_phase.closed || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const phase = String(item.recovery_phase || "assessment");
      const actions = (INCIDENT_RECOVERY_ACTIONS[phase] || []).map(([next, label]) => '<button class="mini-button" type="button" data-incident-recovery-phase="' + escapeHtml(next) + '" data-incident-recovery-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-incident-recovery-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.coordination_title || "")) + ' · ' + escapeHtml(String(item.incident_ref || "")) + '</strong><small>' + escapeHtml(phase) + (item.assigned_to ? ' · assigned: ' + escapeHtml(String(item.assigned_to)) : '') + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No recovery coordination records yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The incident recovery coordination register could not be loaded.";
  }
};
$("#incident-recovery-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#incident-recovery-notice");
  button.disabled = true;
  try {
    await api("/api/incident-recovery-coordination", { method: "POST", body: JSON.stringify({ incident_ref: data.incident_ref, coordination_title: data.coordination_title, assigned_to: data.assigned_to, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadIncidentRecoveryCoordination();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The coordination record could not be recorded.";
  } finally { button.disabled = false; }
});
$("#incident-recovery-list").addEventListener("click", async (event) => {
  const phaseButton = event.target.closest("[data-incident-recovery-phase]");
  const historyButton = event.target.closest("[data-incident-recovery-history]");
  const button = phaseButton || historyButton;
  const notice = $("#incident-recovery-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (phaseButton) {
      await api("/api/incident-recovery-coordination/" + encodeURIComponent(button.dataset.incidentRecoveryId), { method: "PATCH", body: JSON.stringify({ phase: button.dataset.incidentRecoveryPhase }) });
      await loadIncidentRecoveryCoordination();
    } else {
      const data = await api("/api/incident-recovery-coordination/" + encodeURIComponent(button.dataset.incidentRecoveryHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Coordination history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this coordination.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The coordination record could not be updated.";
    button.disabled = false;
  }
});
const EXECUTION_BUDGET_ACTIONS = {
  active: [["paused", "Pause"], ["retired", "Retire"]],
  paused: [["active", "Activate"], ["retired", "Retire"]],
  retired: [["active", "Reactivate"]]
};
const loadExecutionBudgets = async () => {
  const notice = $("#execution-budget-notice"); const list = $("#execution-budget-list"); const summary = $("#execution-budget-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/execution-budgets?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.budgets) ? data.budgets : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No execution budgets registered yet. Register the first budget above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' budget' + (counts.total === 1 ? "" : "s") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + ' · retired ' + (counts.by_status.retired || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (EXECUTION_BUDGET_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-execution-budget-status="' + escapeHtml(next) + '" data-execution-budget-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-execution-budget-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.budget_key || "")) + ' · ' + escapeHtml(String(item.budget_limit)) + ' ' + escapeHtml(String(item.unit || "units")) + ' / ' + escapeHtml(String(item.period || "per_run").replace("per_", "")) + '</strong><small>' + escapeHtml(status) + (item.scope_label ? ' · ' + escapeHtml(String(item.scope_label)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No execution budgets registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The execution budget register could not be loaded.";
  }
};
$("#execution-budget-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#execution-budget-notice");
  button.disabled = true;
  try {
    await api("/api/execution-budgets", { method: "POST", body: JSON.stringify({ budget_key: data.budget_key, scope_label: data.scope_label, budget_limit: data.budget_limit, period: data.period, unit: data.unit }) });
    form.reset();
    notice.hidden = true;
    await loadExecutionBudgets();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The execution budget could not be recorded.";
  } finally { button.disabled = false; }
});
$("#execution-budget-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-execution-budget-status]");
  const historyButton = event.target.closest("[data-execution-budget-history]");
  const button = statusButton || historyButton;
  const notice = $("#execution-budget-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/execution-budgets/" + encodeURIComponent(button.dataset.executionBudgetId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.executionBudgetStatus }) });
      await loadExecutionBudgets();
    } else {
      const data = await api("/api/execution-budgets/" + encodeURIComponent(button.dataset.executionBudgetHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Budget history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this budget.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The execution budget could not be updated.";
    button.disabled = false;
  }
});
const DASHBOARD_WIDGET_ACTIONS = {
  active: [["hidden", "Hide"]],
  hidden: [["active", "Show"]]
};
const loadDashboardWidgets = async () => {
  const notice = $("#dashboard-widget-notice"); const list = $("#dashboard-widget-list"); const summary = $("#dashboard-widget-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/dashboard-widgets?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.widgets) ? data.widgets : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No dashboard widgets configured yet. Add the first widget above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' widget' + (counts.total === 1 ? "" : "s") + '</strong><small>visible ' + (counts.by_status.active || 0) + ' · hidden ' + (counts.by_status.hidden || 0) + ' · layout ordered by position</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (DASHBOARD_WIDGET_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-dashboard-widget-status="' + escapeHtml(next) + '" data-dashboard-widget-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-dashboard-widget-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>#' + escapeHtml(String(item.position ?? 0)) + ' · ' + escapeHtml(String(item.widget_title || "")) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.widget_key || "")) + ' · source: ' + escapeHtml(String(item.source_module || "")) + (item.config_json && item.config_json !== '{}' ? ' · ' + escapeHtml(String(item.config_json)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No dashboard widgets configured yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The dashboard widget register could not be loaded.";
  }
};
$("#dashboard-widget-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#dashboard-widget-notice");
  button.disabled = true;
  try {
    await api("/api/dashboard-widgets", { method: "POST", body: JSON.stringify({ widget_key: data.widget_key, widget_title: data.widget_title, source_module: data.source_module, position: data.position, config_json: data.config_json }) });
    form.reset();
    notice.hidden = true;
    await loadDashboardWidgets();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The dashboard widget could not be recorded.";
  } finally { button.disabled = false; }
});
$("#dashboard-widget-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-dashboard-widget-status]");
  const historyButton = event.target.closest("[data-dashboard-widget-history]");
  const button = statusButton || historyButton;
  const notice = $("#dashboard-widget-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/dashboard-widgets/" + encodeURIComponent(button.dataset.dashboardWidgetId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.dashboardWidgetStatus }) });
      await loadDashboardWidgets();
    } else {
      const data = await api("/api/dashboard-widgets/" + encodeURIComponent(button.dataset.dashboardWidgetHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Widget history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this widget.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The dashboard widget could not be updated.";
    button.disabled = false;
  }
});
const CONTEXTUAL_HELP_ACTIONS = {
  draft: [["published", "Publish"], ["archived", "Archive"]],
  published: [["archived", "Archive"], ["draft", "Unpublish"]],
  archived: [["draft", "Reopen as draft"]]
};
const loadContextualHelp = async () => {
  const notice = $("#contextual-help-notice"); const list = $("#contextual-help-list"); const summary = $("#contextual-help-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/contextual-help?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.entries) ? data.entries : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No help entries written yet. Write the first entry above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' entr' + (counts.total === 1 ? "y" : "ies") + '</strong><small>draft ' + (counts.by_status.draft || 0) + ' · published ' + (counts.by_status.published || 0) + ' · archived ' + (counts.by_status.archived || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "draft");
      const actions = (CONTEXTUAL_HELP_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-contextual-help-status="' + escapeHtml(next) + '" data-contextual-help-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-contextual-help-history="' + id + '">History</button>';
      const bodyPreview = String(item.body || "");
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.title || "")) + '</strong><small>' + escapeHtml(status) + ' · scope: ' + escapeHtml(String(item.view_scope || "")) + ' · ' + escapeHtml(String(item.entry_key || "")) + (bodyPreview ? ' · ' + escapeHtml(bodyPreview.slice(0, 160)) + (bodyPreview.length > 160 ? "…" : "") : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No help entries written yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The contextual help register could not be loaded.";
  }
};
$("#contextual-help-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#contextual-help-notice");
  button.disabled = true;
  try {
    await api("/api/contextual-help", { method: "POST", body: JSON.stringify({ entry_key: data.entry_key, view_scope: data.view_scope, title: data.title, body: data.body }) });
    form.reset();
    notice.hidden = true;
    await loadContextualHelp();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The help entry could not be recorded.";
  } finally { button.disabled = false; }
});
$("#contextual-help-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-contextual-help-status]");
  const historyButton = event.target.closest("[data-contextual-help-history]");
  const button = statusButton || historyButton;
  const notice = $("#contextual-help-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/contextual-help/" + encodeURIComponent(button.dataset.contextualHelpId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.contextualHelpStatus }) });
      await loadContextualHelp();
    } else {
      const data = await api("/api/contextual-help/" + encodeURIComponent(button.dataset.contextualHelpHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Entry history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this entry.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The help entry could not be updated.";
    button.disabled = false;
  }
});
const WEBHOOK_ENDPOINT_ACTIONS = {
  active: [["paused", "Pause"], ["disabled", "Disable"]],
  paused: [["active", "Activate"], ["disabled", "Disable"]],
  disabled: [["active", "Activate"]]
};
const loadWebhookEndpoints = async () => {
  const notice = $("#webhook-endpoint-notice"); const list = $("#webhook-endpoint-list"); const summary = $("#webhook-endpoint-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/webhook-endpoints?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.endpoints) ? data.endpoints : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No webhook endpoints registered yet. Register the first endpoint above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' endpoint' + (counts.total === 1 ? "" : "s") + '</strong><small>active ' + (counts.by_status.active || 0) + ' · paused ' + (counts.by_status.paused || 0) + ' · disabled ' + (counts.by_status.disabled || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "active");
      const actions = (WEBHOOK_ENDPOINT_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-webhook-endpoint-status="' + escapeHtml(next) + '" data-webhook-endpoint-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-webhook-endpoint-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.webhook_name || "")) + '</strong><small>' + escapeHtml(status) + ' · ' + escapeHtml(String(item.webhook_key || "")) + ' → ' + escapeHtml(String(item.target_url || "")) + (item.event_types ? ' · events: ' + escapeHtml(String(item.event_types)) : '') + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No webhook endpoints registered yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The webhook endpoint register could not be loaded.";
  }
};
$("#webhook-endpoint-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#webhook-endpoint-notice");
  button.disabled = true;
  try {
    await api("/api/webhook-endpoints", { method: "POST", body: JSON.stringify({ webhook_key: data.webhook_key, webhook_name: data.webhook_name, target_url: data.target_url, event_types: data.event_types }) });
    form.reset();
    notice.hidden = true;
    await loadWebhookEndpoints();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The webhook endpoint could not be recorded.";
  } finally { button.disabled = false; }
});
$("#webhook-endpoint-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-webhook-endpoint-status]");
  const historyButton = event.target.closest("[data-webhook-endpoint-history]");
  const button = statusButton || historyButton;
  const notice = $("#webhook-endpoint-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/webhook-endpoints/" + encodeURIComponent(button.dataset.webhookEndpointId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.webhookEndpointStatus }) });
      await loadWebhookEndpoints();
    } else {
      const data = await api("/api/webhook-endpoints/" + encodeURIComponent(button.dataset.webhookEndpointHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Endpoint history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this endpoint.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The webhook endpoint could not be updated.";
    button.disabled = false;
  }
});
const PLATFORM_VERSION_ACTIONS = {
  current: [["previous", "Mark previous"], ["deprecated", "Deprecate"]],
  previous: [["current", "Promote to current"], ["deprecated", "Deprecate"]],
  deprecated: [["previous", "Reinstate"]]
};
const loadPlatformVersions = async () => {
  const notice = $("#platform-version-notice"); const list = $("#platform-version-list"); const summary = $("#platform-version-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/platform-versions?limit=50");
    const counts = data.counts || { total: 0, by_status: {} };
    const items = Array.isArray(data.records) ? data.records : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No platform versions recorded yet. Record the first version above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>' + counts.total + ' record' + (counts.total === 1 ? "" : "s") + '</strong><small>current ' + (counts.by_status.current || 0) + ' · previous ' + (counts.by_status.previous || 0) + ' · deprecated ' + (counts.by_status.deprecated || 0) + '</small></div></article>';
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "current");
      const actions = (PLATFORM_VERSION_ACTIONS[status] || []).map(([next, label]) => '<button class="mini-button" type="button" data-platform-version-status="' + escapeHtml(next) + '" data-platform-version-id="' + id + '">' + escapeHtml(label) + '</button>').join("")
        + '<button class="mini-button" type="button" data-platform-version-history="' + id + '">History</button>';
      return '<article class="integration-row"><div><strong>' + escapeHtml(String(item.component_key || "")) + ' · ' + escapeHtml(String(item.version_ref || "")) + '</strong><small>' + escapeHtml(status) + (item.notes ? ' · ' + escapeHtml(String(item.notes)) : '') + ' · recorded ' + escapeHtml(String(item.recorded_at || "")) + '</small></div><div class="provider-discovery-actions">' + actions + '</div></article>';
    }).join("") || '<p class="integration-empty">No platform versions recorded yet.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The platform version register could not be loaded.";
  }
};
$("#platform-version-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#platform-version-notice");
  button.disabled = true;
  try {
    await api("/api/platform-versions", { method: "POST", body: JSON.stringify({ component_key: data.component_key, version_ref: data.version_ref, status: data.status, notes: data.notes }) });
    form.reset();
    notice.hidden = true;
    await loadPlatformVersions();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The platform version record could not be recorded.";
  } finally { button.disabled = false; }
});
$("#platform-version-list").addEventListener("click", async (event) => {
  const statusButton = event.target.closest("[data-platform-version-status]");
  const historyButton = event.target.closest("[data-platform-version-history]");
  const button = statusButton || historyButton;
  const notice = $("#platform-version-notice");
  if (!button) return;
  button.disabled = true;
  try {
    if (statusButton) {
      await api("/api/platform-versions/" + encodeURIComponent(button.dataset.platformVersionId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.platformVersionStatus }) });
      await loadPlatformVersions();
    } else {
      const data = await api("/api/platform-versions/" + encodeURIComponent(button.dataset.platformVersionHistory) + "/events");
      const events = Array.isArray(data.events) ? data.events : [];
      notice.hidden = false;
      notice.textContent = events.length ? "Version history (" + events.length + "): " + events.map((e) => e.event_type).join(", ") : "No history recorded for this version.";
    }
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The platform version could not be updated.";
    button.disabled = false;
  }
});
const loadTechDebt = async () => {
  const notice = $("#tech-debt-notice"); const list = $("#tech-debt-list"); const summary = $("#tech-debt-summary");
  if (!list || !summary || !notice) return;
  try {
    const data = await api("/api/tech-debt?limit=50");
    const counts = data.counts || { total: 0, by_status: {}, by_severity: {}, open_critical: 0 };
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length) { notice.hidden = true; } else { notice.hidden = false; notice.textContent = "No technical debt items recorded yet. Record the first item above."; }
    summary.innerHTML = '<article class="integration-row"><div><strong>'+counts.total+' debt item'+(counts.total===1?"":"s")+'</strong><small>open '+(counts.by_status.open||0)+' · accepted '+(counts.by_status.accepted||0)+' · mitigated '+(counts.by_status.mitigated||0)+' · resolved '+(counts.by_status.resolved||0)+'</small></div></article>'
      + (counts.open_critical ? '<article class="integration-row"><div><strong>'+counts.open_critical+' open critical</strong><small>Triage required</small></div></article>' : '');
    list.innerHTML = items.map((item) => {
      const id = escapeHtml(String(item.id || ""));
      const status = String(item.status || "open");
      const reopen = '<button class="mini-button" type="button" data-tech-debt-status="open" data-tech-debt-id="'+id+'">Reopen</button>';
      const actions = status === "open"
        ? '<button class="mini-button" type="button" data-tech-debt-status="accepted" data-tech-debt-id="'+id+'">Accept</button><button class="mini-button" type="button" data-tech-debt-status="mitigated" data-tech-debt-id="'+id+'">Mitigate</button><button class="mini-button" type="button" data-tech-debt-status="resolved" data-tech-debt-id="'+id+'">Resolve</button>'
        : reopen;
      return '<article class="integration-row"><div><strong>'+escapeHtml(String(item.title||""))+'</strong><small>'+escapeHtml(String(item.area||"general"))+' · '+escapeHtml(String(item.severity||""))+' · '+escapeHtml(status)+(item.source_ref?' · '+escapeHtml(String(item.source_ref)):'')+'</small></div><div class="provider-discovery-actions">'+actions+'</div></article>';
    }).join("") || '<p class="integration-empty">No debt items match the current register.</p>';
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The technical debt register could not be loaded.";
  }
};
$("#tech-debt-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  const notice = $("#tech-debt-notice");
  button.disabled = true;
  try {
    await api("/api/tech-debt", { method: "POST", body: JSON.stringify({ title: data.title, area: data.area, severity: data.severity, description: data.description, source_ref: data.source_ref }) });
    form.reset();
    notice.hidden = true;
    await loadTechDebt();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The technical debt item could not be recorded.";
  } finally { button.disabled = false; }
});
$("#tech-debt-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-tech-debt-status]");
  if (!button) return;
  button.disabled = true;
  const notice = $("#tech-debt-notice");
  try {
    await api("/api/tech-debt/"+encodeURIComponent(button.dataset.techDebtId), { method: "PATCH", body: JSON.stringify({ status: button.dataset.techDebtStatus }) });
    await loadTechDebt();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = error.message || "The debt item could not be updated.";
    button.disabled = false;
  }
});
const governanceForm = (id) => $("#"+id).addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const agentId = String(data.agent_id || "");
  if (!agentId) { $("#workforce-notice").textContent = "Choose an agent."; return; }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (id === "agent-version-form") {
      await api("/api/agents/"+encodeURIComponent(agentId)+"/versions", { method: "POST", body: JSON.stringify({
        display_name: data.display_name, role: data.role, description: data.description,
        capabilities: String(data.capabilities || "").split(",").map((value) => value.trim()).filter(Boolean),
        change_note: data.change_note
      })});
    } else if (id === "agent-permission-form") {
      await api("/api/agents/"+encodeURIComponent(agentId)+"/permissions", { method: "POST", body: JSON.stringify({
        permission_key: data.permission_key, justification: data.justification
      })});
    } else if (id === "agent-trust-form") {
      const checkbox = (name) => form.querySelector('[name="'+name+'"]').checked;
      await api("/api/agents/"+encodeURIComponent(agentId)+"/trust-assessments", { method: "POST", body: JSON.stringify({
        identity_verified: checkbox("identity_verified"), profile_reviewed: checkbox("profile_reviewed"),
        capabilities_reviewed: checkbox("capabilities_reviewed"), permissions_reviewed: checkbox("permissions_reviewed"),
        history_reviewed: checkbox("history_reviewed"), risk_level: data.risk_level, rationale: data.rationale
      })});
    } else {
      await api("/api/agents/"+encodeURIComponent(agentId)+"/recovery-cases", { method: "POST", body: JSON.stringify({
        assignment_id: data.assignment_id || null, failure_category: data.failure_category, summary: data.summary
      })});
    }
    form.reset();
    $("#workforce-notice").textContent = "Governance record saved. Execution remains disabled.";
    await loadWorkforce();
  } catch (error) {
    $("#workforce-notice").textContent = error.message + " Governance changes require an authorized workspace Owner.";
  } finally { button.disabled = false; }
});
["agent-version-form","agent-permission-form","agent-trust-form","agent-recovery-form"].forEach(governanceForm);
$("#agent-governance-versions").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-restore-agent-version]");
  if (!button) return;
  const versionNumber = button.dataset.versionNumber;
  const note = window.prompt("Enter a reason for restoring version " + versionNumber + ":", "Restore from version " + versionNumber);
  if (note === null || !note.trim()) return;
  button.disabled = true;
  try {
    await api("/api/agent-versions/" + encodeURIComponent(button.dataset.restoreAgentVersion) + "/restore", {
      method: "POST",
      body: JSON.stringify({ agent_id: button.dataset.restoreAgent, change_note: note.trim() })
    });
    $("#workforce-notice").textContent = "Profile restored as a new immutable version. Previous versions were not changed.";
    await loadWorkforce();
  } catch (error) {
    $("#workforce-notice").textContent = error.message;
    button.disabled = false;
  }
});
$("#agent-governance-permissions").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-agent-permission-review]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/agent-permissions/"+encodeURIComponent(button.dataset.agentPermissionReview), {
      method: "PATCH", body: JSON.stringify({ status: button.dataset.nextStatus })
    });
    await loadWorkforce();
  } catch (error) { $("#workforce-notice").textContent = error.message; await loadWorkforce(); }
});
$("#agent-governance-recovery").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-agent-recovery-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/agent-recovery-cases/"+encodeURIComponent(select.dataset.agentRecoveryStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadWorkforce();
  } catch (error) { $("#workforce-notice").textContent = error.message; await loadWorkforce(); }
});
$("#agent-directory").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-agent-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/agents/" + encodeURIComponent(select.dataset.agentStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadWorkforce();
  } catch (error) { $("#workforce-notice").textContent = error.message; await loadWorkforce(); }
  finally { select.disabled = false; }
});
$("#agent-assignments").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-assignment-status]");
  if (!select) return;
  select.disabled = true;
  try {
    await api("/api/agent-assignments/" + encodeURIComponent(select.dataset.assignmentStatus), {
      method: "PATCH", body: JSON.stringify({ status: select.value })
    });
    await loadWorkforce();
  } catch (error) { $("#workforce-notice").textContent = error.message; await loadWorkforce(); }
  finally { select.disabled = false; }
});
$("#task-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const dueAt = data.due_at ? new Date(data.due_at + "T00:00:00").toISOString() : null;
  try {
    await api("/api/tasks", { method: "POST", body: JSON.stringify({
      title: data.title, description: data.description, priority: data.priority,
      workspace_id: data.workspace_id || null, due_at: dueAt
    })});
    taskDialog.close();
    form.reset();
    await loadTasks();
  } catch (error) { $("#tasks-notice").textContent = error.message; }
});
$("#task-list").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-task-status]");
  if (!select) return;
  const taskId = select.dataset.taskStatus;
  const previous = state.tasks.find((item) => item.id === taskId)?.status;
  select.disabled = true;
  try {
    await api("/api/tasks/" + encodeURIComponent(taskId), { method: "PATCH", body: JSON.stringify({ status: select.value }) });
    await loadTasks();
  } catch (error) {
    $("#tasks-notice").textContent = error.message;
    if (previous) select.value = previous;
  } finally { select.disabled = false; }
});

const showTaskComments = async (taskId, panel) => {
  panel.dataset.panelType = "comments";
  panel.hidden = false;
  panel.innerHTML = '<div class="loading">Loading task comments…</div>';
  try {
    const result = await api("/api/tasks/" + encodeURIComponent(taskId) + "/comments");
    const comments = result.comments || [];
    panel.innerHTML = '<div class="task-comments">'+(comments.length ? comments.map((item) =>
      '<article class="task-comment"><p>'+escapeHtml(item.body)+'</p><small>'+escapeHtml(new Date(item.created_at).toLocaleString())+'</small></article>'
    ).join("") : '<div class="integration-empty">No comments yet.</div>')+'</div><form class="task-comment-form" data-task-comment-form="'+escapeHtml(taskId)+'"><label class="sr-only" for="task-comment-'+escapeHtml(taskId)+'">Add a comment</label><textarea id="task-comment-'+escapeHtml(taskId)+'" name="body" maxlength="2000" rows="2" required placeholder="Add an update or context…"></textarea><button class="mini-button" type="submit">Add comment</button></form>';
  } catch (error) { panel.textContent = error.message; }
};
const TASK_RUN_NEXT_STATUSES = {
  queued: ["queued", "running", "cancelled"],
  running: ["running", "succeeded", "failed", "cancelled"],
  succeeded: ["succeeded"],
  failed: ["failed"],
  cancelled: ["cancelled"]
};
const showTaskRuns = async (taskId, panel) => {
  panel.hidden = false;
  panel.dataset.panelType = "runs";
  panel.innerHTML = '<div class="loading">Loading run history…</div>';
  try {
    const result = await api("/api/tasks/" + encodeURIComponent(taskId) + "/runs");
    const runs = result.runs || [];
    panel.innerHTML = '<div class="task-run-heading"><strong>Manual run records</strong><button class="mini-button" type="button" data-create-manual-run="'+escapeHtml(taskId)+'">＋ Record manual run</button></div>' +
      (runs.length ? runs.map((run) => {
        const options = (TASK_RUN_NEXT_STATUSES[run.status] || [run.status]).map((value) =>
          '<option value="'+value+'" '+(value===run.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>'
        ).join("");
        return '<div class="task-run-row"><div><strong>'+escapeHtml(run.status.toUpperCase())+'</strong><small>'+escapeHtml(run.execution_mode)+' · '+escapeHtml(run.created_at)+'</small>'+(run.result_summary?'<small>'+escapeHtml(run.result_summary)+'</small>':'')+'</div><label><span>STATUS</span><select data-run-status="'+escapeHtml(run.id)+'">'+options+'</select></label><button class="mini-button" type="button" data-save-run-status="'+escapeHtml(run.id)+'">Update</button>'+(run.status==="failed"&&run.execution_mode==="manual"&&Number(run.attempt_number||1)<5?'<button class="mini-button" type="button" data-retry-task-run="'+escapeHtml(run.id)+'">Retry failed run</button>':'')+'</div>';
      }).join("") : '<div class="integration-empty">No run records yet. Recording a manual run does not execute an agent, automation, or external service.</div>');
  } catch (error) { panel.textContent = error.message; }
};
const showTaskAssignment = (taskId, panel) => {
  panel.hidden = false;
  const assignment = state.agentAssignments.find((item) => item.task_id === taskId && ["proposed","accepted"].includes(item.status));
  if (assignment) {
    const options = (ASSIGNMENT_NEXT_STATUSES[assignment.status] || [assignment.status]).map((value) =>
      '<option value="'+value+'" '+(value===assignment.status?"selected":"")+'>'+escapeHtml(value.toUpperCase())+'</option>'
    ).join("");
    panel.dataset.panelType = "assignment";
    panel.innerHTML = '<div class="task-event"><strong>'+escapeHtml(assignment.agent_name || "Assigned agent")+'</strong><small>'+escapeHtml(assignment.status.toUpperCase())+'</small></div><div class="task-dependency-add"><select data-task-assignment-status>'+options+'</select><button class="mini-button" type="button" data-save-task-assignment="'+escapeHtml(assignment.id)+'">Update assignment</button></div>';
    return;
  }
  const available = state.agents.filter((agent) => agent.status === "available");
  panel.dataset.panelType = "assignment";
  panel.innerHTML = available.length
    ? '<div class="task-dependency-add"><select data-task-agent-select><option value="">Choose an available agent</option>'+available.map((agent)=>'<option value="'+escapeHtml(agent.id)+'">'+escapeHtml(agent.display_name)+' · '+escapeHtml(agent.role)+'</option>').join("")+'</select><button class="mini-button" type="button" data-create-task-assignment="'+escapeHtml(taskId)+'">Propose assignment</button></div>'
    : '<div class="integration-empty">No available agent profiles. Register and mark an agent available in AI Workforce first. No agent will execute automatically.</div>';
};
const showTaskDependencies = async (taskId, panel) => {
  panel.hidden = false;
  panel.innerHTML = '<div class="loading">Loading task dependencies…</div>';
  try {
    const result = await api("/api/tasks/" + encodeURIComponent(taskId) + "/dependencies");
    const dependencies = result.dependencies || [];
    const existing = new Set(dependencies.map((item) => item.id));
    const candidates = state.tasks.filter((item) => item.id !== taskId && !existing.has(item.id));
    panel.innerHTML = '<div class="task-dependency-list">'+(dependencies.length?dependencies.map((item)=>'<div class="task-event"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(TASK_STATUS_LABELS[item.status]||item.status)+'</small></div>').join(""):'<div class="integration-empty">No blocking dependencies yet.</div>')+'</div>'+(candidates.length?'<div class="task-dependency-add"><select data-task-dependency-select><option value="">Choose a task that must finish first</option>'+candidates.map((item)=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.title)+'</option>').join("")+'</select><button class="mini-button" type="button" data-add-dependency="'+escapeHtml(taskId)+'">Add dependency</button></div>':'');
  } catch (error) { panel.textContent = error.message; }
};
$("#task-list").addEventListener("click", async (event) => {
  const createManualRun = event.target.closest("[data-create-manual-run]");
  if (createManualRun) {
    createManualRun.disabled = true;
    try {
      await api("/api/tasks/" + encodeURIComponent(createManualRun.dataset.createManualRun) + "/runs", {
        method: "POST", body: JSON.stringify({ execution_mode: "manual" })
      });
      const panel = taskPanelFor(createManualRun.dataset.createManualRun);
      if (panel) await showTaskRuns(createManualRun.dataset.createManualRun, panel);
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { createManualRun.disabled = false; }
    return;
  }
  const saveRunStatus = event.target.closest("[data-save-run-status]");
  if (saveRunStatus) {
    const panel = saveRunStatus.closest("[data-task-event-panel]");
    const select = panel?.querySelector('[data-run-status="'+CSS.escape(saveRunStatus.dataset.saveRunStatus)+'"]');
    if (!select?.value) return;
    saveRunStatus.disabled = true;
    try {
      await api("/api/task-runs/" + encodeURIComponent(saveRunStatus.dataset.saveRunStatus), {
        method: "PATCH", body: JSON.stringify({ status: select.value })
      });
      const taskCard = saveRunStatus.closest("[data-task-id]");
      if (taskCard) await showTaskRuns(taskCard.dataset.taskId, panel);
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { saveRunStatus.disabled = false; }
    return;
  }
  const retryTaskRun = event.target.closest("[data-retry-task-run]");
  if (retryTaskRun) {
    retryTaskRun.disabled = true;
    try {
      await api("/api/task-runs/" + encodeURIComponent(retryTaskRun.dataset.retryTaskRun) + "/retry", {
        method: "POST", body: JSON.stringify({})
      });
      const panel = retryTaskRun.closest("[data-task-event-panel]");
      const card = retryTaskRun.closest("[data-task-id]");
      if (panel && card) await showTaskRuns(card.dataset.taskId, panel);
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { retryTaskRun.disabled = false; }
    return;
  }
  const runButton = event.target.closest("[data-task-runs]");
  if (runButton) {
    const taskId = runButton.dataset.taskRuns;
    const panel = taskPanelFor(taskId);
    if (!panel) return;
    if (!panel.hidden && panel.dataset.panelType === "runs") { panel.hidden = true; return; }
    await showTaskRuns(taskId, panel);
    return;
  }
  const createAssignment = event.target.closest("[data-create-task-assignment]");
  if (createAssignment) {
    const taskId = createAssignment.dataset.createTaskAssignment;
    const panel = taskPanelFor(taskId);
    const select = panel?.querySelector("[data-task-agent-select]");
    if (!select?.value) { $("#tasks-notice").textContent = "Choose an available agent first."; return; }
    createAssignment.disabled = true;
    try {
      await api("/api/tasks/" + encodeURIComponent(taskId) + "/assignment", {
        method: "POST", body: JSON.stringify({ agent_id: select.value })
      });
      $("#tasks-notice").textContent = "Assignment proposed. No agent execution was started.";
      await loadTasks();
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { createAssignment.disabled = false; }
    return;
  }
  const saveAssignment = event.target.closest("[data-save-task-assignment]");
  if (saveAssignment) {
    const panel = saveAssignment.closest("[data-task-event-panel]");
    const select = panel?.querySelector("[data-task-assignment-status]");
    if (!select?.value) return;
    saveAssignment.disabled = true;
    try {
      await api("/api/agent-assignments/" + encodeURIComponent(saveAssignment.dataset.saveTaskAssignment), {
        method: "PATCH", body: JSON.stringify({ status: select.value })
      });
      $("#tasks-notice").textContent = "Assignment status updated. No agent execution was started.";
      await loadTasks();
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { saveAssignment.disabled = false; }
    return;
  }
  const assignmentButton = event.target.closest("[data-task-assignment]");
  if (assignmentButton) {
    const taskId = assignmentButton.dataset.taskAssignment;
    const panel = taskPanelFor(taskId);
    if (!panel) return;
    if (!panel.hidden && panel.dataset.panelType === "assignment") { panel.hidden = true; return; }
    showTaskAssignment(taskId, panel);
    return;
  }
  const dependencyAdd = event.target.closest("[data-add-dependency]");
  if (dependencyAdd) {
    const taskId = dependencyAdd.dataset.addDependency;
    const panel = taskPanelFor(taskId);
    const select = panel?.querySelector("[data-task-dependency-select]");
    if (!select?.value) { $("#tasks-notice").textContent = "Choose a task dependency first."; return; }
    dependencyAdd.disabled = true;
    try {
      await api("/api/tasks/" + encodeURIComponent(taskId) + "/dependencies", {
        method: "POST", body: JSON.stringify({ depends_on_task_id: select.value })
      });
      $("#tasks-notice").textContent = "Task dependency added.";
      await showTaskDependencies(taskId, panel);
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { dependencyAdd.disabled = false; }
    return;
  }
  const dependencyButton = event.target.closest("[data-task-dependencies]");
  if (dependencyButton) {
    const taskId = dependencyButton.dataset.taskDependencies;
    const panel = taskPanelFor(taskId);
    if (!panel) return;
    if (!panel.hidden && panel.dataset.panelType === "dependencies") { panel.hidden = true; return; }
    panel.dataset.panelType = "dependencies";
    await showTaskDependencies(taskId, panel);
    return;
  }
  const commentButton = event.target.closest("[data-task-comments]");
  if (commentButton) {
    const panel = taskPanelFor(commentButton.dataset.taskComments);
    if (!panel) return;
    if (!panel.hidden && panel.dataset.panelType === "comments") { panel.hidden = true; return; }
    await showTaskComments(commentButton.dataset.taskComments, panel);
    return;
  }
  const saveTemplate = event.target.closest("[data-save-task-template]");
  if (saveTemplate) {
    const task = state.tasks.find((item) => item.id === saveTemplate.dataset.saveTaskTemplate);
    if (!task) return;
    saveTemplate.disabled = true;
    try {
      const dueOffset = window.prompt("Due-date offset in days (0–365). Leave blank for no due date:", "");
      if (dueOffset === null) return;
      const offset = dueOffset.trim() === "" ? null : Number(dueOffset);
      if (offset !== null && (!Number.isInteger(offset) || offset < 0 || offset > 365)) {
        $("#tasks-notice").textContent = "Enter a whole number from 0 to 365, or leave the field blank.";
        return;
      }
      await api("/api/task-templates", { method: "POST", body: JSON.stringify({ task_id: task.id, due_offset_days: offset }) });
      $("#tasks-notice").textContent = "Task template saved.";
      await loadTasks();
    } catch (error) { $("#tasks-notice").textContent = error.message; }
    finally { saveTemplate.disabled = false; }
    return;
  }
  const activityButton = event.target.closest("[data-task-events]");
  if (!activityButton) return;
  const taskId = activityButton.dataset.taskEvents;
  const panel = taskPanelFor(taskId);
  if (!panel) return;
  if (!panel.hidden && panel.dataset.panelType === "activity") { panel.hidden = true; return; }
  panel.dataset.panelType = "activity";
  panel.hidden = false;
  panel.innerHTML = '<div class="loading">Loading task activity…</div>';
  try {
    const result = await api("/api/tasks/" + encodeURIComponent(taskId) + "/events");
    panel.innerHTML = result.events?.length ? result.events.map((item) =>
      '<div class="task-event"><strong>'+escapeHtml(item.event_type)+'</strong><small>'+escapeHtml(item.created_at)+'</small></div>'
    ).join("") : '<div class="integration-empty">No task activity recorded.</div>';
  } catch (error) { panel.textContent = error.message; }
});

$("#task-list").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-task-comment-form]");
  if (!form) return;
  event.preventDefault();
  const taskId = form.dataset.taskCommentForm;
  const body = new FormData(form).get("body");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api("/api/tasks/" + encodeURIComponent(taskId) + "/comments", { method: "POST", body: JSON.stringify({ body }) });
    const panel = taskPanelFor(taskId);
    if (panel) await showTaskComments(taskId, panel);
    $("#tasks-notice").textContent = "Comment added to task activity.";
  } catch (error) { $("#tasks-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#task-template-list").addEventListener("click", async (event) => {
  const useButton = event.target.closest("[data-use-task-template]");
  const deleteButton = event.target.closest("[data-delete-task-template]");
  const button = useButton || deleteButton;
  if (!button) return;
  button.disabled = true;
  try {
    if (useButton) {
      await api("/api/task-templates/" + encodeURIComponent(useButton.dataset.useTaskTemplate) + "/tasks", { method: "POST", body: JSON.stringify({ workspace_id: null }) });
      $("#tasks-notice").textContent = "A new task was created from the template.";
      await loadTasks();
    } else if (deleteButton && window.confirm("Delete this task template? Existing tasks will not be affected.")) {
      await api("/api/task-templates/" + encodeURIComponent(deleteButton.dataset.deleteTaskTemplate), { method: "DELETE" });
      await loadTasks();
    }
  } catch (error) { $("#tasks-notice").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#project-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  try {
    const payload = Object.fromEntries(form.entries());
    const dependencyIds = [...formElement.elements.dependencies.selectedOptions].map((option)=>option.value);
    delete payload.dependencies;
    let projectId = formElement.dataset.id || "";
    if (formElement.dataset.mode === "edit") {
      await api("/api/projects/"+encodeURIComponent(projectId),{method:"PATCH",body:JSON.stringify(payload)});
    } else {
      const created = await api("/api/projects",{method:"POST",body:JSON.stringify(payload)});
      projectId = created.id;
    }
    await api("/api/projects/"+encodeURIComponent(projectId)+"/dependencies",{method:"PUT",body:JSON.stringify({dependency_ids:dependencyIds})});
    projectDialog.close(); showNotice("Project and dependency settings saved."); await load();
  } catch(error) { showNotice(error.message); }
});
$("#shortcut-form").addEventListener("submit", async (event) => {
  event.preventDefault(); const form = event.currentTarget;
  const payload=Object.fromEntries(new FormData(form).entries());
  try {
    if (form.dataset.mode === "edit") await api("/api/shortcuts/"+form.dataset.id,{method:"PATCH",body:JSON.stringify(payload)});
    else await api("/api/shortcuts",{method:"POST",body:JSON.stringify(payload)});
    shortcutDialog.close(); showNotice("Shortcut saved."); await load();
  } catch(error) { showNotice(error.message); }
});
grid.addEventListener("click", async (event) => {
  const button=event.target.closest("button"); if (!button) return;
  const card=button.closest("[data-project]"); if (!card) return;
  const project=state.projects.find((item)=>item.id===card.dataset.project);
  try {
    if (button.classList.contains("collapse-project")) { state.collapsed[project.id]=!state.collapsed[project.id]; localStorage.setItem("xuq-central-command-center-collapsed",JSON.stringify(state.collapsed)); render(); }
    else if (button.classList.contains("move-project-up") || button.classList.contains("move-project-down")) {
      await reorder(state.projects.filter((item)=>item.parent_id===project.parent_id),project.id,button.classList.contains("move-project-up")?-1:1,(id)=>"/api/projects/"+id);
    } else if (button.classList.contains("add-shortcut")) {
      const form=$("#shortcut-form"), select=form.elements.project_id;
      form.reset(); select.innerHTML=state.projects.map((p)=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.name)+'</option>').join("");
      select.value=project.id; form.dataset.mode="create"; delete form.dataset.id;
      $("#shortcut-dialog-title").textContent="Add shortcut"; shortcutDialog.showModal();
    } else if (button.classList.contains("edit-project")) {
      const form=$("#project-form"); form.reset(); form.elements.name.value=project.name; form.elements.description.value=project.description; form.elements.notes.value=project.notes || ""; form.elements.icon.value=project.icon; form.elements.kind.value=project.kind || "project"; form.elements.status.value=project.status || "active"; refreshParentOptions(project.parent_id || "", project.id); form.dataset.mode="edit"; form.dataset.id=project.id; $("#project-dialog-title").textContent="Edit project";
      const dependencyData = await api("/api/projects/"+encodeURIComponent(project.id)+"/dependencies");
      refreshDependencyOptions((dependencyData.dependencies || []).map((item)=>item.depends_on_project_id), project.id);
      projectDialog.showModal();
    } else if (button.classList.contains("delete-project")) {
      const children = state.projects.filter((item)=>item.parent_id===project.id);
      if (children.length) showNotice("Move or delete the "+children.length+" direct child workspace(s) before deleting this workspace.");
      else if (confirm("Request or perform deletion of this project? A different active Owner must approve this exact project first. Linked tasks, resources, shortcuts, or dependencies prevent deletion.")) {
        try {
          const approvalHeaders = await approvalHeadersFor(
            "project.delete",
            "project",
            project.id,
            {
              createIfMissing: true,
              riskLevel: "destructive",
              environment: "other",
              justification: "Delete project " + project.name + " after confirming that no child projects or linked records remain."
            }
          );
          if (!approvalHeaders) {
            showNotice("A separate active Owner approval request for this exact project is now in Approval Center. No project data was deleted. Ask the other Owner to approve it, then retry Delete.");
            document.querySelector('[data-view="approvals"]')?.click();
            return;
          }
          await api("/api/projects/"+encodeURIComponent(project.id),{method:"DELETE",headers:approvalHeaders});
          showNotice("Project deleted and audit event recorded.");
          await load();
        } catch(error) {
          showNotice(error.message);
        }
      }
    } else {
      const row=button.closest("[data-shortcut]"); const shortcut=project.shortcuts.find((item)=>item.id===row.dataset.shortcut);
      if (button.classList.contains("move-shortcut-up") || button.classList.contains("move-shortcut-down")) {
        await reorder(project.shortcuts,shortcut.id,button.classList.contains("move-shortcut-up")?-1:1,(id)=>"/api/shortcuts/"+id);
      } else if (button.classList.contains("edit-shortcut")) {
        const form=$("#shortcut-form"), select=form.elements.project_id; form.reset();
        select.innerHTML=state.projects.map((p)=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.name)+'</option>').join("");
        select.value=project.id; form.elements.title.value=shortcut.title; form.elements.url.value=shortcut.url;
        form.elements.category.value=shortcut.category; form.elements.description.value=shortcut.description || ""; form.elements.environment.value=shortcut.environment || "other"; form.elements.provider.value=shortcut.provider || "";
        form.dataset.mode="edit"; form.dataset.id=shortcut.id; $("#shortcut-dialog-title").textContent="Edit shortcut"; shortcutDialog.showModal();
      } else if (button.classList.contains("shortcut-star")) {
        await api("/api/shortcuts/"+shortcut.id,{method:"PATCH",body:JSON.stringify({favorite:!shortcut.favorite})}); await load();
      } else if (button.classList.contains("shortcut-delete") && confirm("Delete this shortcut?")) {
        await api("/api/shortcuts/"+shortcut.id,{method:"DELETE"}); await load();
      }
    }
  } catch(error) { showNotice(error.message); }
});
grid.addEventListener("click", (event) => {
  const link=event.target.closest(".shortcut-main"); if (!link) return;
  const row=link.closest("[data-shortcut]"); remember(row.dataset.shortcut); updateOverview();
});
$("#export-data").addEventListener("click", async () => {
  try {
    const data=await api("/api/export"); const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
    const link=document.createElement("a"); link.href=URL.createObjectURL(blob); link.download="xuq-central-command-center-backup.json"; link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  } catch(error) { showNotice(error.message); }
});
$("#export-data-v2").addEventListener("click", async () => {
  try {
    const data=await api("/api/export?version=2");
    const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
    const link=document.createElement("a"); link.href=URL.createObjectURL(blob);
    link.download="xuq-central-command-center-backup-v2.json"; link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    showNotice("Portable v2 backup exported. Review the exclusions list before storing it.");
  } catch(error) { showNotice(error.message); }
});
const resetBackupV2RestorePanel = () => {
  state.pendingBackupV2Restore = null;
  $("#backup-v2-restore-panel").hidden = true;
  $("#request-v2-restore-approval").disabled = true;
  $("#check-v2-restore-approval").disabled = true;
  $("#execute-v2-restore").disabled = true;
};
$("#import-file").addEventListener("change", async (event) => {
  const file=event.target.files[0]; if (!file) return;
  resetBackupV2RestorePanel();
  if (file.size > 5 * 1024 * 1024) { showNotice("Backup file exceeds the 5 MiB preview upload limit."); event.target.value=""; return; }
  try {
    const data=JSON.parse(await file.text());
    if (data && (data.version===2 || data.format==="xuq-central-command-center-backup")) {
      const preview=await api("/api/import/preview",{method:"POST",body:JSON.stringify(data)});
      const counts=Object.entries(preview.dataset_counts).map(([name,count])=>name+": "+count).join(", ");
      const capacityMessage=preview.restore_capacity.within_limit
        ? "Within the current restore size limit."
        : "Exceeds the current restore size limit of "+preview.restore_capacity.max_records+" records.";
      if (preview.valid && preview.restore_capacity.within_limit && preview.execution_available === true && preview.source_sha256) {
        state.pendingBackupV2Restore = {
          backup: data,
          sourceSha256: preview.source_sha256,
          approvalId: null,
          idempotencyKey: "backup-v2-" + preview.source_sha256
        };
        $("#backup-v2-restore-panel").hidden = false;
        $("#backup-v2-restore-summary").textContent = "Validated " + preview.total_records + " records. " + counts + ". " + capacityMessage + " Request owner approval, approve it in the Approvals module, then check its status before restoring.";
        const receiptStatus = await api("/api/import/restore/status?source_sha256=" + encodeURIComponent(preview.source_sha256));
        if (receiptStatus.restored) {
          $("#request-v2-restore-approval").disabled = true;
          $("#check-v2-restore-approval").disabled = true;
          $("#execute-v2-restore").disabled = true;
          $("#backup-v2-restore-summary").textContent = "This exact backup was already restored on " + receiptStatus.created_at + ". No duplicate restore will be attempted.";
          showNotice("This backup already has a committed restore receipt. The existing result was found; no new approval or write is needed.");
          return;
        }
        const approvals = await api("/api/approvals");
        const existingApproval = (approvals.approvals || []).find((item) =>
          item.action === "backup.restore" &&
          item.target_type === "backup" &&
          item.target_id === preview.source_sha256 &&
          ["pending", "approved"].includes(item.status) &&
          !item.consumed_at &&
          Date.parse(item.expires_at) > Date.now()
        );
        if (existingApproval) {
          state.pendingBackupV2Restore.approvalId = existingApproval.id;
          $("#request-v2-restore-approval").disabled = true;
          $("#check-v2-restore-approval").disabled = false;
          $("#backup-v2-restore-summary").textContent = "An existing owner approval request was found for this exact backup. Check its status after approving it in the Approvals module.";
        } else {
          $("#request-v2-restore-approval").disabled = false;
        }
        showNotice("V2 backup preview passed. Restore is enabled only behind the owner-controlled execution gate and an exact one-use production approval.");
      } else {
        showNotice("V2 backup validated for preview ("+preview.total_records+" records). "+counts+". "+capacityMessage+" Restore execution remains disabled; no workspace data was changed.");
      }
      return;
    }
    if (!Array.isArray(data.projects)) throw new Error("This backup file is not valid.");
    if (!confirm("Import these legacy projects and shortcuts? Existing projects will be kept.")) return;
    await api("/api/import",{method:"POST",body:JSON.stringify(data)}); await load(); showNotice("Legacy backup imported.");
  } catch(error) { showNotice(error.message); } finally { event.target.value=""; }
});
$("#request-v2-restore-approval").addEventListener("click", async () => {
  const pending = state.pendingBackupV2Restore;
  if (!pending) return;
  const button = $("#request-v2-restore-approval");
  button.disabled = true;
  try {
    const approval = await api("/api/approvals", {
      method: "POST",
      body: JSON.stringify({
        action: "backup.restore",
        target_type: "backup",
        target_id: pending.sourceSha256,
        risk_level: "production",
        environment: "production",
        justification: "Owner-requested restore of the validated portable backup."
      })
    });
    pending.approvalId = approval.id;
    $("#check-v2-restore-approval").disabled = false;
    $("#backup-v2-restore-summary").textContent = "Approval request " + approval.id + " created for this exact backup. Approve it in the Approvals module, then return here and check approval.";
    showNotice("Owner approval requested. No backup data has been restored.");
  } catch(error) {
    button.disabled = false;
    showNotice(error.message);
  }
});
$("#check-v2-restore-approval").addEventListener("click", async () => {
  const pending = state.pendingBackupV2Restore;
  if (!pending || !pending.approvalId) return;
  try {
    const data = await api("/api/approvals");
    const approval = (data.approvals || []).find((item) => item.id === pending.approvalId);
    if (approval && approval.status === "approved" && !approval.consumed_at && Date.parse(approval.expires_at) > Date.now()) {
      $("#execute-v2-restore").disabled = false;
      $("#backup-v2-restore-summary").textContent = "Exact backup approval is approved and unused. You may now execute the restore.";
      showNotice("Owner approval verified. Restore remains a separate explicit action.");
    } else {
      $("#execute-v2-restore").disabled = true;
      $("#backup-v2-restore-summary").textContent = "Approval is not yet approved, has expired, or was already consumed. Approve or renew it in the Approvals module, then check again.";
    }
  } catch(error) { showNotice(error.message); }
});
$("#execute-v2-restore").addEventListener("click", async () => {
  const pending = state.pendingBackupV2Restore;
  if (!pending || !pending.approvalId) return;
  const button = $("#execute-v2-restore");
  button.disabled = true;
  try {
    const response = await api("/api/import/restore", {
      method: "POST",
      body: JSON.stringify({
        backup: pending.backup,
        idempotency_key: pending.idempotencyKey,
        approval_id: pending.approvalId
      })
    });
    resetBackupV2RestorePanel();
    await load();
    showNotice("Backup restore completed. " + response.result.total_records + " records processed; replayed=" + response.result.replayed + ".");
  } catch(error) {
    button.disabled = false;
    showNotice(error.message + " No successful restore was confirmed.");
  }
});
document.addEventListener("keydown",(event)=>{
  if(event.key==="Escape"){const panel=$("#global-search-results");if(panel&&!panel.hidden){panel.hidden=true;$("#search").setAttribute("aria-expanded","false");}}
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();$("#search").focus();}
  if(event.key==="/"&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){event.preventDefault();$("#search").focus();}
});
$("#search").addEventListener("keydown", (event) => {
  if(event.key==="Escape"&&!$("#global-search-results").hidden){
    $("#global-search-results").hidden=true;
    $("#search").setAttribute("aria-expanded","false");
    return;
  }
  if(event.key==="Enter"&&!$("#global-search-results").hidden){
    const first=$("#global-search-results").querySelector("[data-global-search-result], [data-command-result]");
    if(first){event.preventDefault();first.click();}
  }
  if(event.key==="ArrowDown"&&!$("#global-search-results").hidden){
    const first=$("#global-search-results").querySelector("[data-global-search-result], [data-command-result]");
    if(first){event.preventDefault();first.focus();}
  }
});
$("#global-search-results").addEventListener("keydown", (event) => {
  if(!["ArrowDown","ArrowUp"].includes(event.key))return;
  const results=[...$("#global-search-results").querySelectorAll("[data-global-search-result], [data-command-result]")];
  const current=results.indexOf(document.activeElement);
  if(event.key==="ArrowUp"&&current===0){event.preventDefault();$("#search").focus();return;}
  const next=event.key==="ArrowDown"?Math.min(results.length-1,current+1):Math.max(0,current-1);
  if(results[next]){event.preventDefault();results[next].focus();}
});
$("#security-section").addEventListener("click", (event) => {
  const target=event.target.closest("[data-security-view]");
  if(target)setView(target.dataset.securityView);
});
$("#global-search-results").addEventListener("click", (event) => {
  const commandResult=event.target.closest("[data-command-result]");
  if(commandResult){
    const command=state._visibleCommandResults?.[Number(commandResult.dataset.commandResult)];
    if(command)runUniversalCommand(command);
    return;
  }
  const result=event.target.closest("[data-global-search-result]");
  if(!result)return;
  const item=state._visibleGlobalSearch?.[Number(result.dataset.globalSearchResult)];
  if(!item)return;
  $("#global-search-results").hidden=true;
  $("#search").setAttribute("aria-expanded","false");
  $("#search").value=item.title;
  state.query=item.title;
  setView(item.view);
});
$("#command-center").addEventListener("click", (event) => {
  const createProject=event.target.closest('[data-command-action="new-project"]');
  if(createProject){$("#add-project").click();return;}
  const target = event.target.closest("[data-command-view]");
  if (target) setView(target.dataset.commandView);
});
$("#refresh-command-center").addEventListener("click", () => loadCommandOverview());
const showSharedWorkspaceMigrationGate = (preview, message = "") => {
  const main = document.querySelector(".main-content");
  if (!main) return;
  main.querySelectorAll(":scope > :not(.workspace-migration-gate):not(.topbar):not(#frontend-runtime-status)").forEach((node) => { node.hidden = true; });
  const topbar = main.querySelector(".topbar");
  if (topbar) {
    topbar.dataset.workspaceGated = "true";
    topbar.querySelector(".global-search-wrap")?.setAttribute("hidden", "");
    topbar.querySelectorAll(".topbar-actions > button:not(#theme-toggle)").forEach((button) => { button.hidden = true; });
  }
  let gate = main.querySelector(".workspace-migration-gate");
  if (!gate) {
    gate = document.createElement("section");
    gate.className = "workspace-migration-gate";
    main.prepend(gate);
  }
  gate.replaceChildren();
  const card = document.createElement("div");
  card.className = "workspace-migration-card";
  const kicker = document.createElement("span");
  kicker.className = "section-kicker";
  kicker.textContent = "SHARED WORKSPACE SETUP";
  const title = document.createElement("h1");
  title.textContent = "Prepare the shared XûQ workspace";
  const intro = document.createElement("p");
  intro.textContent = message || "The existing project records must be consolidated into the single shared workspace before the application modules are enabled.";
  card.append(kicker, title, intro);

  if (preview) {
    const summary = document.createElement("div");
    summary.className = "workspace-migration-summary";
    summary.textContent = preview.status === "ready"
      ? preview.projectCount + " project records · " + preview.controlPlaneRows + " control-plane records · " + preview.duplicateNameGroups.length + " duplicate-name groups. No records will be deleted or deduplicated."
      : "Migration status: " + preview.status + ".";
    card.append(summary);

    if (Array.isArray(preview.projects) && preview.projects.length) {
      const projectHeading = document.createElement("h2");
      projectHeading.textContent = "Project records to preserve";
      const projectList = document.createElement("ul");
      projectList.className = "workspace-migration-list";
      preview.projects.forEach((project) => {
        const item = document.createElement("li");
        item.textContent = project.name + " — " + (project.kind || "project") + (project.parent_id ? " (hierarchical)" : "");
        projectList.append(item);
      });
      card.append(projectHeading, projectList);
    }

    if (Array.isArray(preview.notes) && preview.notes.length) {
      const notes = document.createElement("ul");
      notes.className = "workspace-migration-notes";
      preview.notes.forEach((note) => {
        const item = document.createElement("li");
        item.textContent = note;
        notes.append(item);
      });
      card.append(notes);
    }
  }

  const actions = document.createElement("div");
  actions.className = "workspace-migration-actions";
  const button = document.createElement("button");
  button.className = "primary-button";
  button.type = "button";
  button.textContent = "Consolidate existing workspace data";
  button.disabled = !preview || preview.status !== "ready" || !preview.safeToApply || preview.canApply !== true;
  const signInHint = document.createElement("p");
  signInHint.className = "workspace-migration-hint";
  signInHint.textContent = preview?.canApply === true
    ? "Only a verified workspace Owner can approve this one-time data move. Cloudflare members receive their assigned role after signing in."
    : "A workspace Owner must approve this one-time data move. Other authorized members can view the report but cannot apply it.";
  button.addEventListener("click", async () => {
    if (!preview?.fingerprint || !window.confirm("Move all 17 existing project records and 7 control-plane records into the shared XûQ workspace? All records will be preserved, including the 8 same-name project pairs. Nothing will be deleted or deduplicated.")) return;
    button.disabled = true;
    button.textContent = "Consolidating…";
    try {
      const response = await fetch("/api/organization/legacy-data-migration/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          fingerprint: preview.fingerprint,
          confirmation: "CONSOLIDATE_SHARED_WORKSPACE_DATA"
        })
      });
      const result = await response.json();
      if (!response.ok || !result.applied || result.preview?.status !== "complete") {
        throw new Error(result.error || result.migration?.notes?.join(" ") || "The migration could not be verified.");
      }
      window.location.reload();
    } catch (error) {
      button.disabled = false;
      button.textContent = "Consolidate existing workspace data";
      signInHint.textContent = error.message || "The migration did not complete. No successful result was confirmed.";
    }
  });
  actions.append(button);
  card.append(actions, signInHint);
  gate.append(card);
};

const initializeWorkspace = async () => {
  setWorkspaceAuthState("checking");
  setFrontendRuntimeStatus("Checking your sign-in and workspace status…", "pending");
  let initializationFinished = false;
  const startupController = new AbortController();
  const startupTimeout = window.setTimeout(() => startupController.abort(), 12000);
  const watchdog = window.setTimeout(() => {
    if (!initializationFinished) {
      setFrontendRuntimeStatus("Workspace startup is taking longer than expected. Check your connection, then reload this page. If it repeats, report that the startup check did not finish.", "warning");
    }
  }, 8000);
  const finishInitialization = () => {
    initializationFinished = true;
    window.clearTimeout(watchdog);
    window.clearTimeout(startupTimeout);
  };
  try {
    const response = await fetch("/api/organization/legacy-data-migration/preview", {
      credentials: "same-origin",
      headers: { "Accept": "application/json" },
      cache: "no-store",
      signal: startupController.signal
    });
    if (response.redirected) {
      setWorkspaceAuthState("signed-out");
      showSharedWorkspaceMigrationGate(null, "The workspace request was redirected to a sign-in page. Complete Cloudflare Access or GitHub sign-in, then reload this page.");
      finishInitialization();
      setFrontendRuntimeStatus("The workspace redirected this request to authentication instead of returning its status.", "warning");
      return;
    }
    if (response.status === 401) {
      setWorkspaceAuthState("signed-out");
      showSharedWorkspaceMigrationGate(null, "Your browser is not presenting an active workspace session. Use one of the sign-in options above, then reload the workspace.");
      finishInitialization();
      setFrontendRuntimeStatus("Sign-in is required before workspace modules can load.", "warning");
      return;
    }
    if (response.status === 403) {
      setWorkspaceAuthState("restricted");
      showSharedWorkspaceMigrationGate(null, "Your identity reached the workspace, but this account is not authorized to complete the required Owner review. Ask an authorized XûQ Organization Owner to review access.");
      finishInitialization();
      setFrontendRuntimeStatus("The signed-in account does not have permission to open the workspace.", "warning");
      return;
    }
    const preview = await response.json().catch(() => null);
    if (response.ok && preview && typeof preview.status === "string") setWorkspaceAuthState("authenticated");
    else setWorkspaceAuthState("unknown");
    if (!response.ok || !preview || typeof preview.status !== "string" || preview.status !== "complete") {
      showSharedWorkspaceMigrationGate(preview, !preview
        ? "The workspace returned an unreadable status response. Reload the page and retry; no data changes were made."
        : preview.status === "schema_pending"
          ? "The required identity and migration schema has not been applied yet. No project data has been changed."
          : "The existing workspace data is not yet in its verified shared state. Review the report below; no data was changed by this check.");
      finishInitialization();
      setFrontendRuntimeStatus("Workspace access is waiting on the existing shared-workspace readiness check. No migration was started.", "warning");
      return;
    }
    setFrontendRuntimeStatus("Workspace access verified. Loading portfolio and command-center data…", "pending");
    const loaded = await load();
    if (!loaded) {
      finishInitialization();
      setFrontendRuntimeStatus("Your sign-in was accepted, but the project data request failed. Read the workspace error below and retry after the service is available.", "error");
      return;
    }
    await loadOperations();
    setFrontendRuntimeStatus("");
    finishInitialization();
  } catch (error) {
    setWorkspaceAuthState("unknown");
    const timeoutMessage = "The sign-in check timed out after 12 seconds. The authentication or workspace status service did not respond.";
    const failureMessage = error?.name === "AbortError" ? timeoutMessage : (error?.message || "Unexpected browser or network error");
    showSharedWorkspaceMigrationGate(null, "Workspace startup could not be verified: " + failureMessage + ". The application modules remain locked.");
    setFrontendRuntimeStatus(error?.name === "AbortError" ? timeoutMessage : "Workspace startup failed before module data could load. Reload the page; if it repeats, share the visible error with the maintainer.", "error");
    finishInitialization();
  }
};

initializeWorkspace();

if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, { once: true });
}

$("#access-review-create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (data.decision === "change_role" && !data.decision_role) throw new Error("Choose the recommended role before saving a role-change decision.");
    const result = await api("/api/admin/access-reviews", { method: "POST", body: JSON.stringify({ title: data.title, due_at: data.due_at || null }) });
    form.reset();
    $("#admin-notice").textContent = "Access review snapshot created. Decisions are recommendations only; they do not change membership access.";
    await loadAccessReviews();
    if (result.cycle?.id) await loadAccessReviewDetail(result.cycle.id);
  } catch (error) { $("#admin-notice").textContent = error.message || "Access review could not be created."; }
  finally { button.disabled = false; }
});
$("#admin-access-reviews-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-access-review-open]");
  if (button) await loadAccessReviewDetail(button.dataset.accessReviewOpen);
});
$("#admin-access-review-detail").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-access-review-item]");
  if (!form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await api("/api/admin/access-reviews/" + encodeURIComponent(form.dataset.reviewId) + "/items/" + encodeURIComponent(form.dataset.accessReviewItem), {
      method: "PATCH", body: JSON.stringify({ decision: data.decision, decision_role: data.decision === "change_role" ? (data.decision_role || null) : null, notes: data.notes || "" })
    });
    $("#admin-notice").textContent = "Review decision recorded. Membership permissions were not changed.";
    await loadAccessReviewDetail(form.dataset.reviewId);
    await loadAccessReviews();
  } catch (error) { $("#admin-notice").textContent = error.message || "Decision could not be saved."; }
  finally { button.disabled = false; }
});
$("#admin-access-review-detail").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-access-review-complete]");
  if (!button) return;
  button.disabled = true;
  try {
    await api("/api/admin/access-reviews/" + encodeURIComponent(button.dataset.accessReviewComplete) + "/complete", { method: "POST", body: "{}" });
    $("#admin-notice").textContent = "Access review completed by an Owner. Historical decisions remain recommendations only.";
    await loadAccessReviewDetail(button.dataset.accessReviewComplete);
    await loadAccessReviews();
  } catch (error) { $("#admin-notice").textContent = error.message || "Review could not be completed."; button.disabled = false; }
});

$("#knowledge-relationship-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form).entries());
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await api("/api/knowledge/relationships", {
      method: "POST",
      body: JSON.stringify({
        source_document_id: data.source_document_id,
        target_document_id: data.target_document_id,
        relationship_type: data.relationship_type,
        description: data.description
      })
    });
    form.reset();
    $("#knowledge-notice").textContent = "Knowledge relationship created and recorded in both documents' append-only event histories.";
    await loadKnowledgeGraph();
  } catch (error) {
    $("#knowledge-notice").textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
});
$("#knowledge-graph").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete-knowledge-relationship]");
  if (!button) return;
  if (!window.confirm("Remove this relationship? The relationship removal will remain in both documents' event histories.")) return;
  button.disabled = true;
  try {
    await api("/api/knowledge/relationships/" + encodeURIComponent(button.dataset.deleteKnowledgeRelationship), { method: "DELETE" });
    $("#knowledge-notice").textContent = "Knowledge relationship removed; both document event histories were preserved.";
    await loadKnowledgeGraph();
  } catch (error) {
    $("#knowledge-notice").textContent = error.message;
    button.disabled = false;
  }
});

/* Aurora Glass: pointer-reactive light over the aurora field. */
(() => {
  const root = document.documentElement;
  const backdrop = document.querySelector(".aurora-backdrop");
  if (!backdrop) return;
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  if (reduceMotion || !finePointer) return;
  let frame = 0;
  let nextX = 70;
  let nextY = 20;
  const paint = () => {
    frame = 0;
    root.style.setProperty("--pointer-x", nextX + "%");
    root.style.setProperty("--pointer-y", nextY + "%");
    root.style.setProperty("--pointer-o", "1");
  };
  window.addEventListener("pointermove", (event) => {
    nextX = Math.round((event.clientX / window.innerWidth) * 100);
    nextY = Math.round((event.clientY / window.innerHeight) * 100);
    if (!frame) frame = window.requestAnimationFrame(paint);
  }, { passive: true });
  document.addEventListener("pointerleave", () => root.style.setProperty("--pointer-o", "0"));
})();

