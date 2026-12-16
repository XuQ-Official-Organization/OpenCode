// Native Cloudflare Workers D1 binding adapter for D1Ledger.
// D1Ledger consumes a small query()/batch() contract. The Cloudflare
// Workers binding exposes prepare()/batch(); this adapter bridges the two
// without an API token or REST round-trip. No writes happen at construction.
// Evidence: L2 contract tests only; a real D1 binding still requires G3.

const READ_SQL = /^\\s*(?:SELECT|PRAGMA|EXPLAIN)\\b/i;

function normalizeResult(result) {
  if (!result || typeof result !== "object") throw new TypeError("D1 binding returned an invalid result");
  return {
    results: Array.isArray(result.results) ? result.results : [],
    meta: result.meta ?? null,
  };
}

function prepareBound(binding, sql, params) {
  if (typeof sql !== "string" || sql.trim() === "") throw new TypeError("D1 SQL must be a non-empty string");
  if (!Array.isArray(params)) throw new TypeError("D1 params must be an array");
  const statement = binding.prepare(sql);
  if (!statement || typeof statement.bind !== "function") throw new TypeError("D1 prepare() did not return a bindable statement");
  return params.length ? statement.bind(...params) : statement;
}

/** Wrap env.DB (native Cloudflare D1 binding) in the D1Ledger query/batch contract. */
export function createCloudflareD1BindingAdapter(binding) {
  if (!binding || typeof binding.prepare !== "function" || typeof binding.batch !== "function") {
    throw new TypeError("Cloudflare D1 binding requires prepare() and batch()");
  }

  return {
    id: "cloudflare-d1-binding",
    providerId: "cloudflare",
    capabilities: ["health", "storage", "quota"],
    async query(sql, params = []) {
      const statement = prepareBound(binding, sql, params);
      const result = READ_SQL.test(sql)
        ? await statement.all()
        : await statement.run();
      return normalizeResult(result);
    },
    async batch(statements) {
      if (!Array.isArray(statements) || statements.length === 0) {
        throw new TypeError("D1 batch requires a non-empty statements array");
      }
      const prepared = statements.map((item) => {
        if (!item || typeof item !== "object") throw new TypeError("D1 batch statement must be an object");
        return prepareBound(binding, item.sql, item.params ?? []);
      });
      const results = await binding.batch(prepared);
      if (!Array.isArray(results) || results.length !== prepared.length) {
        throw new TypeError("D1 batch returned an invalid result set");
      }
      return results.map(normalizeResult);
    },
  };
}
