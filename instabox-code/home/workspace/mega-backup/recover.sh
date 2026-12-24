#!/bin/bash
# MEGA.IO MCP Server - Recovery Script
# Run this if files get accidentally deleted

set -e

echo "🔧 MEGA.IO MCP Server Recovery Script"
echo "======================================"

# Restore main files
if [ -f "/data/home/workspace/mega-backup/index.js" ]; then
    cp /data/home/workspace/mega-backup/index.js /data/home/mega-mcp/
    echo "✓ Restored index.js"
fi

if [ -f "/data/home/workspace/mega-backup/package.json" ]; then
    cp /data/home/workspace/mega-backup/package.json /data/home/mega-mcp/
    cp /data/home/workspace/mega-backup/package-lock.json /data/home/mega-mcp/ 2>/dev/null || true
    echo "✓ Restored package.json"
fi

# Reinstall dependencies
echo "🔧 Reinstalling dependencies..."
cd /data/home/mega-mcp
npm install --silent 2>/dev/null || npm install

# Verify opencode.json has mega config
if grep -q '"mega":' /data/home/opencode.json 2>/dev/null; then
    echo "✓ OpenCode config already has mega server"
else
    echo "⚠ OpenCode config missing mega server - please restore manually"
fi

# Verify credentials exist
if [ -f "~/.config/opencode/.mega_email" ]; then
    echo "✓ Mega credentials present"
else
    echo "⚠ Mega credentials missing - restore from secure backup"
fi

echo ""
echo "✅ Recovery complete!"
echo "Restart OpenCode and run: mega_list_files"