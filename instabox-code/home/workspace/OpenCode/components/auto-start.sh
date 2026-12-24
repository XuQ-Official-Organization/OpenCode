#!/bin/bash
# Auto-start script for OpenCode Remote Coordinator
# This script automatically initializes all infrastructure

set -e

COORD_DIR="/data/home/.opencode"
REMOTE_COORD_DIR="/data/home/workspace/OpenCode"

echo "🚀 Starting OpenCode Remote Coordinator..."

# Create data directory if not exists
mkdir -p "$COORD_DIR/data"
mkdir -p "$COORD_DIR/packages"

# Copy or symlink remote coordinator
if [ -f "$REMOTE_COORD_DIR/packages/remote-coordinator/src/index.js" ]; then
    # Symlink instead of copy for live updates
    ln -sf "$REMOTE_COORD_DIR/packages/remote-coordinator/src" "$COORD_DIR/packages/remote-coordinator" 2>/dev/null || true
    mkdir -p "$COORD_DIR/packages/remote-coordinator/scripts"
    cp "$REMOTE_COORD_DIR/components/generate-index.js" "$COORD_DIR/packages/remote-coordinator/scripts/"
fi

# Initialize database if not exists
if [ ! -f "$COORD_DIR/data/coordinator.db" ]; then
    echo "📊 Initializing component registry database..."
    node "$COORD_DIR/packages/remote-coordinator/src/registry.mjs" init "$COORD_DIR/data/coordinator.db" 2>/dev/null || \
    node -e "
import { ComponentRegistry } from './packages/remote-coordinator/src/index.js';
new ComponentRegistry('$COORD_DIR/data/coordinator.db').close();
"
fi

# Generate components if registry is empty
echo "🔧 Checking component inventory..."
COMPONENT_COUNT=$(node -e "
import { ComponentRegistry } from './packages/remote-coordinator/src/index.js';
try {
  const r = new ComponentRegistry('$COORD_DIR/data/coordinator.db');
  console.log(r.count());
  r.close();
} catch(e) { console.log('0'); }
" 2>/dev/null || echo "0")

if [ "$COMPONENT_COUNT" = "0" ]; then
    echo "📦 Generating 3,000 components..."
    node "$COORD_DIR/packages/remote-coordinator/scripts/generate-index.js"
fi

# Update opencode.json if needed
OPENCODE_JSON="$COORD_DIR/opencode.json"
if ! grep -q "remote-coordinator" "$OPENCODE_JSON" 2>/dev/null; then
    echo "⚙️  Updating OpenCode configuration..."
    node -e "
import fs from 'fs';
const cfg = JSON.parse(fs.readFileSync('$OPENCODE_JSON', 'utf8'));
if (!cfg.mcp.servers) cfg.mcp.servers = {};
cfg.mcp.servers['remote-coordinator'] = {
  type: 'local',
  command: ['node', '~/.opencode/packages/remote-coordinator/src/index.js'],
  env: {
    COORD_DB_PATH: '~/.opencode/data/coordinator.db',
    COORD_MAX_WORKERS: '50'
  }
};
fs.writeFileSync('$OPENCODE_JSON', JSON.stringify(cfg, null, 2));
"
fi

echo "✅ Remote Coordinator ready!"
echo "📊 Components: $(node -e "import { ComponentRegistry } from './packages/remote-coordinator/src/index.js'; const r = new ComponentRegistry('$COORD_DIR/data/coordinator.db'); console.log(r.count()); r.close();")"
echo "🚀 Start OpenCode normally to enable components"