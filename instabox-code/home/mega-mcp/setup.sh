#!/bin/bash
# Quick Setup Script for Mega.io MCP Server
# Just run this script and enter your Mega credentials when prompted!

set -e

echo "=========================================="
echo "  Mega.io MCP Server - Quick Setup"
echo "=========================================="
echo ""

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
    echo "[1/4] Installing dependencies..."
    npm install --silent
    echo "      ✓ Dependencies installed"
fi

# Create credential files
echo "[2/4] Setting up Mega credentials..."
echo ""

# Get credentials from user (using environment variables if available)
if [ -n "$MEGA_EMAIL" ] && [ -n "$MEGA_PASSWORD" ]; then
    echo "      Using MEGA_EMAIL and MEGA_PASSWORD environment variables"
    echo "$MEGA_EMAIL" > ~/.config/opencode/.mega_email
    echo "$MEGA_PASSWORD" > ~/.config/opencode/.mega_password
    echo "      ✓ Credentials saved"
else
    # Fall back to interactive mode
    read -p "      Enter your MEGA email: " mega_email
    read -s -p "      Enter your MEGA password: " mega_password
    echo ""
    
    echo "$mega_email" > ~/.config/opencode/.mega_email
    echo "$mega_password" > ~/.config/opencode/.mega_password
    echo "      ✓ Credentials saved"
fi

# Set secure permissions
chmod 600 ~/.config/opencode/.mega_email 2>/dev/null || true
chmod 600 ~/.config/opencode/.mega_password 2>/dev/null || true

# Update opencode.json if needed
echo "[3/4] Configuring OpenCode..."
OC_CONFIG="/data/home/opencode.json"

if ! grep -q '"mega":' "$OC_CONFIG" 2>/dev/null; then
    # Add mega server config to opencode.json
    python3 << 'EOF'
import json

with open("/data/home/opencode.json", "r") as f:
    config = json.load(f)

config["mcp"]["servers"]["mega"] = {
    "type": "local",
    "command": ["node", "/data/home/mega-mcp/index.js"],
    "env": {
        "MEGA_EMAIL": "{file:~/.config/opencode/.mega_email}",
        "MEGA_PASSWORD": "{file:~/.config/opencode/.mega_password}"
    }
}

with open("/data/home/opencode.json", "w") as f:
    json.dump(config, f, indent=2)
EOF
    echo "      ✓ OpenCode configured"
else
    echo "      ✓ Already configured"
fi

echo "[4/4] All set!"
echo ""
echo "=========================================="
echo "  Setup Complete!"
echo "=========================================="
echo ""
echo "Mega MCP Server is now ready!"
echo ""
echo "Available tools:"
echo "  • mega_list_files   - List files in Mega storage"
echo "  • mega_download_file - Download files from Mega"
echo "  • mega_upload_file  - Upload files to Mega"
echo "  • mega_delete_file  - Delete files from Mega"
echo ""
echo "Restart OpenCode to load the new MCP server."
echo ""
echo "Your Mega credentials are stored at:"
echo "  • ~/.config/opencode/.mega_email"
echo "  • ~/.config/opencode/.mega_password"
echo ""
echo "To test, restart OpenCode and run:"
echo "  mega_list_files"
echo ""