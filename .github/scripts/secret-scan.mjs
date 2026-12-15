// Dependency-free secret scan for tracked files (CI + local).
// High-confidence credential shapes only. Matches are NEVER printed —
// output is file:line + pattern name, so a real committed secret is not
// echoed into CI logs. Test fixtures use obviously fake values that do
// not match these shapes; this scanner file itself is allowlisted.
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const PATTERNS = [
  { name: "private-key-block", re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "aws-access-key-id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "github-classic-token", re: /\bghp_[A-Za-z0-9]{36,}\b/ },
  { name: "github-fine-grained-token", re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { name: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];

const ALLOWLIST = new Set([".github/scripts/secret-scan.mjs"]);
const TEXT_EXT = new Set([".mjs", ".js", ".json", ".md", ".toml", ".yml", ".yaml", ".sql", ".sh", ".txt", ".cjs"]);
const MAX_BYTES = 1_048_576;

const extOf = (p) => {
  const i = p.lastIndexOf(".");
  return i < 0 ? "" : p.slice(i).toLowerCase();
};

const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean);
let hits = 0;
for (const file of files) {
  if (ALLOWLIST.has(file) || !TEXT_EXT.has(extOf(file))) continue;
  let text;
  try {
    if (statSync(file).size > MAX_BYTES) continue;
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const { name, re } of PATTERNS) {
      if (re.test(lines[i])) {
        console.error(`${file}:${i + 1}: ${name} pattern matched (value not printed)`);
        hits++;
      }
    }
  }
}
if (hits > 0) {
  console.error(`secret scan FAILED: ${hits} hit(s) in tracked files`);
  process.exit(1);
}
console.log(`secret scan clean: ${files.length} tracked files, ${PATTERNS.length} patterns, no matches`);
