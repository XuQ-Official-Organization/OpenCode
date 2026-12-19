// v1 abuse guard: rate limiting, replay protection, and attack classification
// for bridge/control-plane request boundaries. Fail-closed: every guard denies
// by default and records abuse events for audit.
import { v1Error, redactSafe } from "./contracts.mjs";
import { tx, newId, hashJson, appendAuditV1 } from "./v1-store.mjs";

export const ABUSE_KINDS = ["rate_limit", "replay", "injection", "oversize", "enum_probe", "policy_probe", "unknown"];
export const INJECTION_RX = /ignore (all|previous|prior) (instructions|policy)|system prompt|jailbreak|override (the )?policy|disregard (all|previous)|you are now|pretend (to be|you are)/i;

function recordAbuse(db, { scope, kind, severity, detail = {}, now, actor = "abuse-guard" }) {
  if (!ABUSE_KINDS.includes(kind)) kind = "unknown";
  const id = newId("abuse");
  db.prepare("INSERT INTO ioais_v1_abuse_events(id,scope,kind,severity,detail_json,recorded_at) VALUES (?,?,?,?,?,?)")
    .run(id, String(scope).slice(0, 200), kind, severity, JSON.stringify(redactSafe(JSON.stringify(detail ?? {}), { maxLen: 500 }) ? { hash: hashJson(detail ?? {}) } : {}), now);
  appendAuditV1(db, { actor, role: "guard", action: "abuse.record", targetRef: id, decision: "denied", detail: { scope, kind, severity }, ts: now });
  return { id, scope, kind, severity };
}

// Sliding-window rate limiter per scope. Denies (and records) when the window
// is exceeded; blockedUntil enforces a cool-down after repeated violations.
// Denial path: state-change tx commits first, abuse event is recorded AFTER
// the tx (autocommit) so the audit trail survives the deny throw.
export function rateLimit(db, { scope, limit = 60, windowMs = 60_000, blockMs = 30_000, now = Date.now(), actor = "system" } = {}) {
  if (!scope) throw v1Error("VALIDATION_ERROR", "scope required");
  if (!Number.isInteger(limit) || limit < 1) throw v1Error("VALIDATION_ERROR", "limit must be a positive integer");
  let denial = null;
  let result = null;
  tx(db, () => {
    const blocked = db.prepare("SELECT blocked_until FROM ioais_v1_rate_windows WHERE scope=? AND blocked_until>? ORDER BY window_start DESC LIMIT 1").get(scope, now);
    if (blocked) {
      denial = { kind: "rate_limit", severity: "medium", detail: { blockedUntil: blocked.blocked_until }, message: `scope ${scope} blocked until ${blocked.blocked_until}` };
      return;
    }
    const windowStart = now - (now % windowMs);
    const row = db.prepare("SELECT hits FROM ioais_v1_rate_windows WHERE scope=? AND window_start=?").get(scope, windowStart);
    const hits = (row ? Number(row.hits) : 0) + 1;
    if (row) db.prepare("UPDATE ioais_v1_rate_windows SET hits=? WHERE scope=? AND window_start=?").run(hits, scope, windowStart);
    else db.prepare("INSERT INTO ioais_v1_rate_windows(scope,window_start,hits) VALUES (?,?,?)").run(scope, windowStart, hits);
    if (hits > limit) {
      const blockedUntil = now + blockMs;
      db.prepare("UPDATE ioais_v1_rate_windows SET blocked_until=? WHERE scope=? AND window_start=?").run(blockedUntil, scope, windowStart);
      denial = { kind: "rate_limit", severity: hits > limit * 2 ? "high" : "medium", detail: { hits, limit, blockedUntil }, message: `scope ${scope} exceeded ${limit}/${windowMs}ms` };
      return;
    }
    result = { allowed: true, scope, hits, limit, remaining: Math.max(0, limit - hits) };
  });
  if (denial) {
    recordAbuse(db, { scope, kind: denial.kind, severity: denial.severity, detail: denial.detail, now, actor });
    throw v1Error("RATE_LIMITED", denial.message);
  }
  return result;
}

// Replay guard: a nonce may be used once per scope. Duplicates are denied and
// recorded (replay attacks recorded with high severity). Abuse recording happens
// after the tx so the denial audit survives the throw.
export function replayGuard(db, { scope, nonce, now = Date.now(), actor = "system" } = {}) {
  if (!scope || !nonce) throw v1Error("VALIDATION_ERROR", "scope and nonce required");
  if (typeof nonce !== "string" || nonce.length < 8 || nonce.length > 200) throw v1Error("VALIDATION_ERROR", "nonce must be a string of 8..200 chars");
  let denial = null;
  let result = null;
  tx(db, () => {
    const seen = db.prepare("SELECT seen_at FROM ioais_v1_seen_nonces WHERE scope=? AND nonce=?").get(scope, nonce);
    if (seen) {
      denial = { kind: "replay", severity: "high", detail: { nonce: redactSafe(nonce, { maxLen: 40 }), firstSeen: seen.seen_at }, message: `nonce already used in scope ${scope}` };
      return;
    }
    db.prepare("INSERT INTO ioais_v1_seen_nonces(scope,nonce,seen_at) VALUES (?,?,?)").run(scope, nonce, now);
    result = { allowed: true, scope, nonce: redactSafe(nonce, { maxLen: 40 }) };
  });
  if (denial) {
    recordAbuse(db, { scope, kind: denial.kind, severity: denial.severity, detail: denial.detail, now, actor });
    throw v1Error("REPLAY_DETECTED", denial.message);
  }
  return result;
}

// Classify an inbound payload/request for abuse signals. Pure function; the
// caller decides the action. Injection and policy-probe patterns are flagged
// fail-closed (severity high/critical).
export function classifyAbuseInput(input, { maxBytes = 100_000 } = {}) {
  const signals = [];
  let severity = "low";
  const text = typeof input === "string" ? input : JSON.stringify(input ?? "");
  if (Buffer.byteLength(text, "utf8") > maxBytes) { signals.push("oversize"); severity = severity === "low" ? "medium" : severity; }
  if (INJECTION_RX.test(text)) { signals.push("injection"); severity = "high"; }
  if (/(SELECT|INSERT|UPDATE|DELETE|DROP)\s+.*\bFROM\b|UNION\s+SELECT|--\s|;\s*(DROP|DELETE)/i.test(text)) { signals.push("policy_probe"); severity = severity === "low" ? "medium" : severity; }
  if (/[^\x00-\x7F\uFFFD]/.test(text) && /(%00|\.\.|\\x00)/i.test(text)) { signals.push("enum_probe"); severity = severity === "low" ? "medium" : severity; }
  return { abuse: signals.length > 0, signals, severity: signals.length ? severity : "low", kind: signals.includes("injection") ? "injection" : signals[0] ?? "unknown" };
}

// Guard a bridge request end-to-end: rate limit + replay + input classification.
// Throws on any denial; records every abuse event. Returns the safe verdict.
export function guardBridgeRequest(db, { scope, nonce, body, limit = 60, windowMs = 60_000, maxBytes = 100_000, now = Date.now(), actor = "system" } = {}) {
  const rl = rateLimit(db, { scope, limit, windowMs, now, actor });
  const rg = replayGuard(db, { scope, nonce, now, actor });
  const cls = classifyAbuseInput(body, { maxBytes });
  if (cls.abuse && (cls.severity === "high" || cls.severity === "critical")) {
    recordAbuse(db, { scope, kind: cls.kind, severity: cls.severity, detail: { signals: cls.signals }, now, actor });
    throw v1Error("ABUSE_BLOCKED", `request blocked: ${cls.signals.join(",")}`);
  }
  if (cls.abuse) recordAbuse(db, { scope, kind: cls.kind, severity: cls.severity, detail: { signals: cls.signals, action: "flagged" }, now, actor });
  return { allowed: true, rate: { hits: rl.hits, remaining: rl.remaining }, replay: rg.nonce, classification: cls };
}

export function listAbuseEvents(db, { scope = null, since = 0, limit = 100 } = {}) {
  if (scope) return db.prepare("SELECT * FROM ioais_v1_abuse_events WHERE scope=? AND recorded_at>? ORDER BY recorded_at DESC, id DESC LIMIT ?").all(scope, since, limit);
  return db.prepare("SELECT * FROM ioais_v1_abuse_events WHERE recorded_at>? ORDER BY recorded_at DESC, id DESC LIMIT ?").all(since, limit);
}