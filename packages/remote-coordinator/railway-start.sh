#!/usr/bin/env bash
# Diagnostic start command: verify binary download + port binding on Railway.
set -euo pipefail

PORT="${PORT:-8080}"
echo "startup: PORT=$PORT PWD=$(pwd) HOME=${HOME:-unset}" >> /data/startup.log 2>&1 || true

# Download the pinned OpenCode v2.6.4 binary if missing.
if [ ! -x ./.runtime/opencode-bin ]; then
  echo "startup: downloading binary" >> /data/startup.log 2>&1 || true
  mkdir -p .runtime
  curl -fsSL https://github.com/anomalyco/opencode/releases/download/v2.6.4/opencode-linux-x64.tar.gz -o .runtime/opencode.tar.gz
  tar -xzf .runtime/opencode.tar.gz -C .runtime
  BIN="$(find .runtime -name opencode -type f | head -n 1)"
  install -m 0755 "$BIN" .runtime/opencode-bin
  rm -f .runtime/opencode.tar.gz
  echo "startup: binary downloaded" >> /data/startup.log 2>&1 || true
else
  echo "startup: binary already present" >> /data/startup.log 2>&1 || true
fi

echo "startup: binary version:" >> /data/startup.log 2>&1 || true
./.runtime/opencode-bin --version >> /data/startup.log 2>&1 || true

# Run a simple HTTP server on $PORT to verify port binding works.
echo "startup: starting HTTP server on $PORT" >> /data/startup.log 2>&1 || true
exec node -e "
const http = require('http');
const server = http.createServer((req, res) => {
  res.writeHead(200, {'Content-Type': 'text/plain'});
  res.end('OK - Railway port binding works on port ' + process.env.PORT);
});
server.listen(Number(process.env.PORT || 8080), '0.0.0.0', () => {
  console.log('listening on ' + (process.env.PORT || 8080));
});
"
