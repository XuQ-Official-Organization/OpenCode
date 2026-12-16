// Advanced Reasoning Engine (Module 02) — structured, artifact-based, depth-adaptive.
import { parseIntent } from "./intent.mjs";

function decompose(intent) {
  const subs = [];
  if (intent.files.length) for (const f of intent.files) subs.push({ id: `sp-${subs.length + 1}`, text: `handle ${f}`, kind: "file" });
  const parts = intent.objective.split(/\band\b|\bthen\b/i).map((s) => s.trim()).filter((s) => s.length > 3);
  for (const p of parts.slice(0, 6)) subs.push({ id: `sp-${subs.length + 1}`, text: p, kind: "objective-part" });
  if (!subs.length) subs.push({ id: "sp-1", text: intent.objective, kind: "objective" });
  return subs;
}

function scoreApproach(a, ctx) {
  // Deterministic heuristic scoring; lowered by risk keywords and dependency fan-out.
  let score = 50;
  score -= (a.risks?.length ?? 0) * 8;
  score -= (a.steps?.length ?? 1) * 2;
  if (a.approach.includes("decomposed")) score += ctx.complexity === "high" ? 20 : -5;
  if (a.approach.includes("direct")) score += ctx.complexity === "low" ? 15 : -10;
  return Math.max(0, Math.min(100, score));
}

export function reasoningPipeline(text, { candidates } = {}) {
  const intent = typeof text === "string" ? parseIntent(text) : text;
  const subproblems = decompose(intent);
  const assumptions = intent.ambiguities.map((a) => `assumed resolved: ${a}`);
  const uncertainty = intent.ambiguities.length === 0 && intent.missingRequirements.length === 0 ? "low"
    : intent.ambiguities.length <= 2 ? "medium" : "high";

  let alternatives;
  if (intent.complexity === "low" && !candidates) {
    alternatives = [{ id: "alt-1", approach: "direct single-agent", steps: subproblems.map((s) => s.text), risks: [] }];
  } else {
    const base = candidates ?? [
      { id: "alt-1", approach: "direct implementation", steps: subproblems.map((s) => s.text), risks: intent.files.length > 2 ? ["multi-file coupling"] : [] },
      { id: "alt-2", approach: "decomposed parallel implementation", steps: subproblems.map((s) => s.text), risks: ["coordination overhead", "quota cost"] },
      { id: "alt-3", approach: "incremental with checkpoints", steps: subproblems.map((s) => s.text), risks: ["slower wall-clock"] },
    ];
    alternatives = base.map((a) => ({ ...a, score: scoreApproach(a, intent) }));
    alternatives.sort((x, y) => y.score - x.score);
  }
  const selected = alternatives[0];
  return {
    intent, subproblems, alternatives,
    selectedId: selected?.id ?? null,
    rationale: intent.complexity === "low" ? "trivial task: single-agent direct (no forced multi-agent cost)" : "highest heuristic score under complexity/risk",
    assumptions, uncertainty,
    contradictions: [],
    escalate: uncertainty === "high",
  };
}
