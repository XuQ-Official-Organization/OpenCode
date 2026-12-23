// Component Identity - OC-CIEP
// Canonical ID format: <type>.<path> where type ∈ {skill, tool, subagent}, path = dot-separated lowercase segments
// Pattern: /^[a-z0-9][a-z0-9._-]*$/
// Each segment must be non-empty and match [a-z0-9][a-z0-9._-]*

export const COMPONENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

const VALID_TYPES = new Set(["skill", "tool", "subagent"]);

export function validateComponentId(id) {
  if (typeof id !== "string" || id.length === 0) return false;
  const parts = id.split(".");
  if (parts.length === 0) return false;
  // First part must be one of the allowed types
  if (!VALID_TYPES.has(parts[0])) return false;
  // All parts must match the pattern
  return parts.every(part => COMPONENT_ID_PATTERN.test(part));
}

export function generateComponentId(type, path) {
  if (!VALID_TYPES.has(type)) throw new TypeError("invalid component type");
  const parts = [type, ...path.split(".")];
  if (parts.some(p => p.length === 0)) throw new Error("path segments cannot be empty");
  return parts.join(".");
}
