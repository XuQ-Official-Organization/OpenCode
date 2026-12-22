// U6 egress classification — enforced at dispatch (single choke-point).
export const DATA_CLASSES = ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "SENSITIVE", "SECRET"];
export const CLASS_RANK = Object.fromEntries(DATA_CLASSES.map((c, i) => [c, i]));

export class EgressError extends Error {
  constructor(code, message) { super(message); this.name = "EgressError"; this.code = code; }
}

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/,
  /\b(password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*\S+/i,
  /\b[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, // JWT-shaped
];
const CONFIDENTIAL_HINTS = [
  /\bcustomer\b/i, /\bproprietary\b/i, /\bconfidential\b/i, /\bSSN\b/,
  /\bcredit card\b/i, /\bsalary\b/i, /\bmedical\b/i, /\bpatient\b/i,
];

export function scanSecrets(text = "") {
  const hits = [];
  for (const p of SECRET_PATTERNS) if (p.test(text)) hits.push(p.source.slice(0, 40));
  return hits;
}

// Effective class = max(declared, detected floor). Mixed/uncertain ⇒ at least CONFIDENTIAL.
export function classifyTask({ dataClass = "INTERNAL", text = "" } = {}) {
  const secretHits = scanSecrets(text);
  if (secretHits.length) return { effectiveClass: "SECRET", secretHits, uncertain: false };
  let floor = dataClass;
  if (CONFIDENTIAL_HINTS.some((p) => p.test(text)) && CLASS_RANK[floor] < CLASS_RANK.CONFIDENTIAL)
    floor = "CONFIDENTIAL";
  return { effectiveClass: floor, secretHits: [], uncertain: floor === "CONFIDENTIAL" && dataClass !== "CONFIDENTIAL" };
}

// Free/unverified routing: only PUBLIC/INTERNAL, and never above the model's verified data ceiling.
export function assertEgress(task, modelRow) {
  const text = [task.title ?? "", task.criteria_json ?? ""].join("\n");
  const { effectiveClass, secretHits } = classifyTask({ dataClass: task.data_class, text });
  if (effectiveClass === "SECRET") throw new EgressError("SECRET_REJECTED", "secret-shaped content must never reach a provider");
  if (!modelRow) return { effectiveClass, allowed: true, reason: "unregistered mock provider (test profile)" };
  const ceiling = modelRow.data_class_max ?? "INTERNAL";
  const free = modelRow.free_eligible === 1;
  if (free && CLASS_RANK[effectiveClass] > CLASS_RANK.INTERNAL)
    throw new EgressError("DATA_CLASS_BLOCKED", `${effectiveClass} data may not go to a free provider`);
  if (CLASS_RANK[effectiveClass] > CLASS_RANK[ceiling])
    throw new EgressError("DATA_CLASS_BLOCKED", `${effectiveClass} exceeds model ceiling ${ceiling}`);
  return { effectiveClass, allowed: true };
}
