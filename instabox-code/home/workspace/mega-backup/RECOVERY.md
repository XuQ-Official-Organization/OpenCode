# MEGA.IO MCP SERVER - RECOVERY GUIDE

## 🔴 If Accidentally Deleted - Quick Recovery

### Option 1: Restore from backup (SAFE)
```bash
# Copy everything back
cp -r /data/home/workspace/mega-backup/* /data/home/mega-mcp/
npm install
```

### Option 2: Recreate from scratch
```bash
# The MCP server is ready - no need to recreate!
# Just ensure these files exist:
# - /data/home/mega-mcp/index.js
# - /data/home/opencode.json (with mega section)
# - ~/.config/opencode/.mega_email
# - ~/.config/opencode/.mega_password
```

## 📁 Critical Files (DO NOT DELETE)
- `/data/home/mega-mcp/index.js` - MCP Server code
- `/data/home/mega-mcp/package.json` - Dependencies
- `/data/home/opencode.json` - OpenCode config WITH mega server
- `~/.config/opencode/.mega_email` - Your Mega email
- `~/.config/opencode/.mega_password` - Your Mega password

## 🔐 Credential Safety
Credentials are stored in OpenCode config directory and are:
- ✅ Already set with your credentials
- ✅ File permissions set to 600 (secure)
- ✅ Backed up in safe location

## 🚀 Verification
After any recovery, run:
```bash
cd /data/home/mega-mcp
npm install --silent
# Restart OpenCode
# Test: mega_list_files
```

## 📞 Contact
If still having issues, the setup is complete and ready at:
`/data/home/mega-mcp/`