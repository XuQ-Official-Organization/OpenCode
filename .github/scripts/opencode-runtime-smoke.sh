#!/usr/bin/env bash
set -euo pipefail
set +x

# Pinned runtime compatibility gate for the upstream OpenCode Linux x64 release.
# This downloads one immutable official release asset, verifies its published
# SHA-256, and runs a local throwaway managed service with no credentials.
# It does not deploy, write external resources, or expose the runner to secrets.

VERSION="2.6.4"
ARCH="${1:-x64}"
case "${ARCH}" in
  x64)
    EXPECTED_MACHINE="x86_64"
    ARCHIVE_NAME="opencode-linux-x64.tar.gz"
    ARCHIVE_SHA256="df2551f1e95cb7f2a2582643303693faf09d0cda16689d5f9f7b1ff380bdd170"
    ;;
  arm64)
    EXPECTED_MACHINE="aarch64"
    ARCHIVE_NAME="opencode-linux-arm64.tar.gz"
    ARCHIVE_SHA256="14416c34a8b777a9f4f1631eb17b6c4d075c0c7b9a715d45eb7782217437af19"
    ;;
  *)
    echo "Unsupported OpenCode smoke architecture: ${ARCH}" >&2
    exit 2
    ;;
esac
ARCHIVE_URL="https://github.com/anomalyco/opencode/releases/download/v${VERSION}/${ARCHIVE_NAME}"

actual_machine="$(uname -m)"
if [[ "${ARCH}" = "arm64" ]]; then
  [[ "${actual_machine}" = "aarch64" || "${actual_machine}" = "arm64" ]]
else
  [[ "${actual_machine}" = "${EXPECTED_MACHINE}" ]]
fi
tmp="$(mktemp -d)"
pid=""
cleanup() {
  if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
    kill -TERM "${pid}" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "${pid}" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "${pid}" 2>/dev/null; then
      kill -KILL "${pid}" 2>/dev/null || true
    fi
    wait "${pid}" 2>/dev/null || true
  fi
  rm -rf "${tmp}"
}
trap cleanup EXIT

mkdir -p "${tmp}/extract" "${tmp}/home" "${tmp}/config/opencode" "${tmp}/state" "${tmp}/data" "${tmp}/cache"
chmod 700 "${tmp}/home" "${tmp}/config" "${tmp}/config/opencode" "${tmp}/state" "${tmp}/data" "${tmp}/cache"

curl --fail --silent --show-error --location --retry 2 "${ARCHIVE_URL}" -o "${tmp}/opencode.tar.gz"
printf '%s  %s\n' "${ARCHIVE_SHA256}" "${tmp}/opencode.tar.gz" | sha256sum --check --status
tar -xzf "${tmp}/opencode.tar.gz" -C "${tmp}/extract"
bin="$(find "${tmp}/extract" -type f -name opencode -perm -u+x -print -quit)"
test -n "${bin}"
reported="$("${bin}" --version)"
case "${reported}" in
  *"${VERSION}"*) ;;
  *) echo "FAIL: official OpenCode candidate reported an unexpected version" >&2; exit 1 ;;
esac

port="$((40000 + RANDOM % 10000))"
password="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
CONFIG_HOME="${tmp}/config" TEST_PASSWORD="${password}" TEST_PORT="${port}" node --input-type=module -e '
  import { writeFileSync } from "node:fs";
  const config = { hostname: "127.0.0.1", port: Number(process.env.TEST_PORT), password: process.env.TEST_PASSWORD };
  writeFileSync(process.env.CONFIG_HOME + "/opencode/service.json", JSON.stringify(config), { mode: 0o600 });
'
chmod 600 "${tmp}/config/opencode/service.json"

env \
  HOME="${tmp}/home" \
  XDG_CONFIG_HOME="${tmp}/config" \
  XDG_STATE_HOME="${tmp}/state" \
  XDG_DATA_HOME="${tmp}/data" \
  XDG_CACHE_HOME="${tmp}/cache" \
  OPENCODE_DISABLE_MODELS_FETCH=1 \
  OPENCODE_DISABLE_CLAUDE_CODE=1 \
  OPENCODE_DISABLE_PROJECT_CONFIG=1 \
  "${bin}" serve --service --hostname 127.0.0.1 --port "${port}" \
  >"${tmp}/server.log" 2>&1 &
pid=$!

ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "${pid}" 2>/dev/null; then
    echo "FAIL: official OpenCode candidate exited before readiness" >&2
    cat "${tmp}/server.log" >&2
    exit 1
  fi
  status="$(curl --silent --output "${tmp}/info.json" --write-out '%{http_code}' --connect-timeout 1 --max-time 3 --user "opencode:${password}" "http://127.0.0.1:${port}/api/info" || true)"
  if [[ "${status}" = "200" ]]; then ready=1; break; fi
  sleep 1
done
if [[ "${ready}" != "1" ]]; then
  echo "FAIL: official OpenCode candidate did not become ready within 60 seconds" >&2
  cat "${tmp}/server.log" >&2
  exit 1
fi

node --input-type=module -e '
  import { readFileSync, statSync } from "node:fs";
  const info = JSON.parse(readFileSync(process.argv[1], "utf8"));
  if (info.version !== process.argv[2] || !Number.isInteger(info.pid) || info.pid <= 0 || !Array.isArray(info.urls)) {
    throw new Error("unexpected /api/info contract");
  }
  const mode = statSync(process.argv[3]).mode & 0o777;
  if (mode !== 0o600) throw new Error("service registration file is not mode 0600");
' "${tmp}/info.json" "${VERSION}" "${tmp}/state/opencode/service.json"

unauth="$(curl --silent --output /dev/null --write-out '%{http_code}' --connect-timeout 2 --max-time 3 "http://127.0.0.1:${port}/api/info" || true)"
if [[ "${unauth}" != "401" ]]; then
  echo "FAIL: unauthenticated /api/info returned HTTP ${unauth}, expected 401" >&2
  exit 1
fi

kill -TERM "${pid}"
for _ in $(seq 1 20); do
  kill -0 "${pid}" 2>/dev/null || break
  sleep 0.25
done
if kill -0 "${pid}" 2>/dev/null; then
  echo "FAIL: official OpenCode service did not stop gracefully" >&2
  exit 1
fi
wait "${pid}" 2>/dev/null || true
pid=""
test ! -e "${tmp}/state/opencode/service.json"

echo "PASS: OpenCode v${VERSION} Linux ${ARCH} asset checksum, --service startup, Basic auth, /api/info, private registration, and graceful shutdown"
