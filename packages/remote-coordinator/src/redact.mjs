// Secret-shaped text redaction for logs/reports/error surfaces.
// Standalone module (no imports) so every layer — broker, provider
// adapters, supervisor — can redact upstream/error text before it is
// returned, recorded, or thrown, without import cycles.

/**
 * Redact anything token-shaped before it reaches logs/reports. Over-redaction
 * is safe here (log text only, never parsed back): auth schemes (Bearer/
 * Basic), JWTs, SigV4 signature/credential material, key=value secret
 * assignments (quoted or bare), URL userinfo passwords, AWS access-key ids,
 * GitHub/broker token shapes, private-key blocks. Bare identifiers that are
 * not secret-shaped (e.g. a 40-hex commit SHA) are left untouched.
 */
const SECRET_KEY_NAMES = "password|passwd|pwd|client[_-]?secret|secret[_-]?access[_-]?key|secret|api[_-]?key|access[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|id[_-]?token|token|signature|x-amz-signature|x-amz-credential|credential|private[_-]?key";
export function redactSecrets(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, "[REDACTED-PRIVATE-KEY]")
    .replace(/(gh[pousr]_[A-Za-z0-9_]{10,})/g, "[REDACTED-GITHUB-TOKEN]")
    .replace(/(brk_[A-Za-z0-9]{8,})/g, "[REDACTED-BROKER-REF]")
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED-AWS-KEY-ID]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED-JWT]")
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=:-]+/gi, "$1 [REDACTED]")
    .replace(new RegExp(`((?:${SECRET_KEY_NAMES})\\s*[:=]\\s*")([^"]*)(")`, "gi"), "$1[REDACTED]$3")
    .replace(new RegExp(`((?:${SECRET_KEY_NAMES})\\s*[:=]\\s*')([^']*)(')`, "gi"), "$1[REDACTED]$3")
    .replace(new RegExp(`((?:${SECRET_KEY_NAMES})\\s*[:=]\\s*)\\S+`, "gi"), "$1[REDACTED]");
}
