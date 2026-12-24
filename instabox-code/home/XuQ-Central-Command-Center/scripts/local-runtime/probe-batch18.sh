#!/usr/bin/env bash
# Runtime evidence probes for capability batch 18 (IDs 203-213, Platform
# Experience). #205 (Customizable Dashboard) confirmed genuinely unimplemented;
# #213 has only field-help fragments (no help system) — recorded, queued.
# Frontend interaction coverage comes from tests/frontend-*.test.mjs; the
# Playwright authenticated pass is scripts/local-runtime/ui-smoke.mjs.
set -uo pipefail
cd "$(dirname "$0")/../.."
bash scripts/local-runtime/touch.sh
PASS=0; FAIL=0
probe() { # probe <expect-code> <path> [label]
  local expect="$1" path="$2" label="${3:-$2}"
  local code; code=$(curl -s -m 15 -o /tmp/xuq-probe.bin -w '%{http_code}' "$base$path")
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); printf 'ok   %s GET %s\n' "$code" "$label";
  else FAIL=$((FAIL+1)); printf 'FAIL %s(expected %s) GET %s\n' "$code" "$expect" "$label"; fi
}
. scripts/local-runtime/.session.env

echo "=== #210 PWA + #212 shell assets ==="
probe 200 / "" "#212 app shell"
probe 200 /manifest.webmanifest "" "#210 web manifest"
probe 200 /sw.js "" "#210 service worker"
probe 200 /icon.svg "" "#210 app icon"
probe 200 /app.js "" "#212 application bundle"
probe 200 /styles.css "" "#212 stylesheet"
probe 200 /invite "" "#212 invitation page"

echo "=== security headers on shell ==="
CSP=$(curl -s -m 10 -D - -o /dev/null "$base/" | grep -ci 'content-security-policy')
XCT=$(curl -s -m 10 -D - -o /dev/null "$base/" | grep -ci 'x-content-type-options')
if [ "$CSP" -ge 1 ] && [ "$XCT" -ge 1 ]; then PASS=$((PASS+1)); echo "ok   security headers present (CSP + nosniff)";
else FAIL=$((FAIL+1)); echo "FAIL security headers missing (CSP=$CSP XCT=$XCT)"; fi

echo "batch18 static probes: $PASS pass, $FAIL fail"