# Mega.io MCP Server - All Agents Setup
## Complete, Ready-to-Use Configuration

### 📋 Quick Start (Copy-Paste Ready)

```bash
# 1. Install dependencies
cd /data/home/mega-mcp
npm install --silent

# 2. Set your Mega credentials (REPLACE THESE WITH YOUR ACTUAL CREDENTIALS)
cat >> ~/.config/opencode/.mega_email << 'EOF'
YOUR_MEGA_EMAIL_HERE
EOF

cat >> ~/.config/opencode/.mega_password << 'EOF'
YOUR_MEGA_PASSWORD_HERE
EOF

# 3. Set secure permissions
chmod 600 ~/.config/opencode/.mega_email
chmod 600 ~/.config/opencode/.mega_password

# 4. Restart OpenCode
# Then test: mega_list_files
```

### 🔧 What's Already Configured

**MCP Server Location:** `/data/home/mega-mcp/index.js`

**Credentials Files:**
- Email: `~/.config/opencode/.mega_email`
- Password: `~/.config/opencode/.mega_password`

**Auto-configured in opencode.json:**
- Server name: `mega`
- Type: `local`
- Command: `node /data/home/mega-mcp/index.js`

### 📦 Available Tools (All Agents Can Use)

| Tool | Usage Example |
|------|---------------|
| `mega_list_files` | `mega_list_files` |
| `mega_download_file` | `mega_download_file { "handle": "123", "filename": "file.zip" }` |
| `mega_upload_file` | `mega_upload_file { "path": "/path/to/file.txt" }` |
| `mega_delete_file` | `mega_delete_file { "handle": "123" }` |

### 🔐 Security Notes

- Credentials are stored in plain text (as required by megajs)
- Set file permissions to 600: `chmod 600 ~/.config/opencode/.mega_*`
- Only grant access to trusted agents
- Consider creating a separate Mega account for automation

### 🚀 Verification

After setup, run this in OpenCode:
```
mega_list_files
```

It should return a JSON list of your Mega files! ✨