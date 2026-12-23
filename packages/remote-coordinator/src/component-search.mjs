// Component Search - OC-CIEP
// Full-text search, category/tag/license/permission filtering, capability and
// dependency search, pagination and ranking. Pure functions over registry rows.

/**
 * Normalize a search query: lowercase, collapse whitespace.
 */
export function normalizeQuery(q) {
  return String(q ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Tokenize a search query into terms for scoring.
 */
export function tokenizeQuery(q) {
  return normalizeQuery(q).split(" ").filter((t) => t.length > 0);
}

/**
 * Score a component row against query terms. Higher is better.
 * Exact id match > name match > description match > tag match.
 */
export function scoreComponent(row, terms) {
  if (!terms || terms.length === 0) return 1;
  const id = String(row.component_id ?? "").toLowerCase();
  const name = String(row.name ?? "").toLowerCase();
  const desc = String(row.description ?? "").toLowerCase();
  let tags = [];
  try { tags = JSON.parse(row.tags ?? "[]").map((t) => String(t).toLowerCase()); } catch { tags = []; }
  let score = 0;
  for (const term of terms) {
    // Exact id match is the strongest signal; give it a dominant weight
    // so it always outranks name/description/tag partial matches.
    if (id === term) {
      score += 100;
    } else {
      if (id.includes(term)) score += 15;
      if (name.includes(term)) score += 5;
      if (desc.includes(term)) score += 2;
      if (tags.some((t) => t.includes(term))) score += 3;
    }
  }
  return score;
}

/**
 * Search components: filter + score + sort + paginate.
 * @param {Array} rows - component rows from registry.listComponents or a raw list
 * @param {object} opts - { query, type, category, tags, license, securityClass, lifecycleState, limit, offset }
 */
export function searchComponents(rows, opts = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const query = normalizeQuery(opts.query);
  const terms = tokenizeQuery(query);

  let filtered = list;
  if (opts.type) filtered = filtered.filter((r) => r.type === opts.type);
  if (opts.category) filtered = filtered.filter((r) => r.category === opts.category);
  if (opts.securityClass) filtered = filtered.filter((r) => r.securityClass === opts.securityClass);
  if (opts.lifecycleState) filtered = filtered.filter((r) => r.lifecycleState === opts.lifecycleState);
  if (opts.license) filtered = filtered.filter((r) => r.license === opts.license);
  if (opts.provenance) filtered = filtered.filter((r) => String(r.provenance ?? "").includes(opts.provenance));

  if (opts.tags && Array.isArray(opts.tags) && opts.tags.length > 0) {
    filtered = filtered.filter((r) => {
      let tags = [];
      try { tags = JSON.parse(r.tags ?? "[]").map((t) => String(t).toLowerCase()); } catch { tags = []; }
      return opts.tags.every((t) => tags.includes(String(t).toLowerCase()));
    });
  }

  if (terms.length > 0) {
    filtered = filtered.filter((r) => scoreComponent(r, terms) > 0);
    filtered.sort((a, b) => scoreComponent(b, terms) - scoreComponent(a, terms));
  }

  const total = filtered.length;
  const offset = Number.isInteger(opts.offset) && opts.offset >= 0 ? opts.offset : 0;
  const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : total;
  const page = filtered.slice(offset, offset + limit);
  return { total, offset, limit, results: page };
}

/**
 * Capability search: components whose id, name, description, or tags mention a capability.
 */
export function searchByCapability(rows, capability) {
  const cap = normalizeQuery(capability);
  if (!cap) return [];
  return searchComponents(rows, { query: cap }).results;
}

/**
 * Dependency search: components whose dependencies include the given name.
 */
export function searchByDependency(rows, dep) {
  const d = String(dep ?? "").toLowerCase();
  const list = Array.isArray(rows) ? rows : [];
  return list.filter((r) => {
    let deps = [];
    try { deps = JSON.parse(r.dependencies ?? "[]").map((x) => String(x).toLowerCase()); } catch { deps = []; }
    return deps.includes(d);
  });
}
