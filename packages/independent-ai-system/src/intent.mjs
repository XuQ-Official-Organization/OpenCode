// Intent & Context Engine (Module 01) — deterministic, inspectable.
const VAGUE = [/\bthing\b/i, /\bstuff\b/i, /\bsoon\b/i, /\bbetter\b/i, /\bsomething\b/i, /\bwhatever\b/i, /\bgood\b/i];
const CONSTRAINT_KEYWORDS = /\b(must(?: not)?|never|always|only|exactly|at most|at least|before|after|deadline)\b/gi;
function extractConstraints(clean) {
  const hits = [...clean.matchAll(CONSTRAINT_KEYWORDS)];
  return hits.map((m, i) => {
    const start = m.index;
    const next = hits[i + 1]?.index ?? clean.length;
    let end = next;
    for (const stop of [".", ";"]) { const p = clean.indexOf(stop, start); if (p !== -1 && p < end) end = p; }
    return clean.slice(start, end).trim().replace(/\s+and\s*$/i, "").trim();
  }).filter(Boolean);
}
const FILE_RE = /[\w./-]+\.(?:mjs|js|ts|sql|md|json|py|rs|go)\b/g;
const VERBS = /^(build|implement|fix|add|refactor|write|design|investigate|analyze|create|update|remove|migrate|test|deploy|explain|compare)\b/i;

export function parseIntent(text, { dataClassHint = "INTERNAL" } = {}) {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const objective = sentences[0] ?? clean;
  const constraints = extractConstraints(clean);
  const files = [...new Set(clean.match(FILE_RE) ?? [])];
  const ambiguities = [];
  if (!clean) ambiguities.push("empty request");
  if (clean && !VERBS.test(clean)) ambiguities.push("no clear action verb at start");
  for (const v of VAGUE) if (v.test(clean)) ambiguities.push(`vague term: ${v.source.replace(/[\\^$*.|?]/g, "")}`);
  if (clean.length < 20) ambiguities.push("request too short to determine outcome");
  const hasOutcome = /\b(pass|tests?|complete|done|working|verified|report|file|document|deploy|output)\b/i.test(clean);
  const missingRequirements = [];
  if (!hasOutcome) missingRequirements.push("no measurable expected outcome stated");
  if (files.length === 0 && /\b(repo|file|code|module|database|api)\b/i.test(clean)) missingRequirements.push("scope mentioned but no file/module identified");
  const complexityWords = (clean.match(/\b(and|also|then|while|multi|complex|refactor|migrate|distributed|concurrent)\b/gi) ?? []).length;
  const complexity = clean.length > 400 || complexityWords >= 3 || files.length >= 4 ? "high" : clean.length > 150 || complexityWords >= 1 ? "medium" : "low";
  return {
    text: clean,
    objective, constraints, files, ambiguities, missingRequirements,
    expectedOutcome: hasOutcome ? "stated" : null,
    dataClassHint, complexity,
    structured: Boolean(objective) && ambiguities.length === 0,
  };
}

// Never silently invent facts: vague intent surfaces issues instead of proceeding silently.
export function validateIntent(intent, { strict = false } = {}) {
  const issues = [...intent.ambiguities, ...intent.missingRequirements];
  const valid = issues.length === 0;
  if (strict && !valid) { const e = new Error(`intent issues: ${issues.join("; ")}`); e.code = "PLAN_INVALID"; throw e; }
  return { valid, issues, requiresClarification: !valid };
}
