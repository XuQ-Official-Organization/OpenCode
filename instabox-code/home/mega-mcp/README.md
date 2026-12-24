# Mega.io MCP Server

This is a custom MCP (Model Context Protocol) server that provides integration with Mega.io cloud storage for OpenCode.

## Features

The MCP server provides the following tools:

- `mega_list_files` - List files in your Mega cloud storage
- `mega_download_file` - Download a file from Mega to your local machine
- `mega_upload_file` - Upload a file from your local machine to Mega
- `mega_delete_file` - Delete a file or folder from Mega
- `mega_find_folder` - Find a folder by name in your Mega storage
- `mega_get_link` - Get a public download link for a file

## Setup

### 1. Install Dependencies

```bash
cd /data/home/mega-mcp
npm install
```

### 2. Configure Credentials

You need to set up your Mega account credentials:

**Option A: Using OpenCode config files (recommended)**
```bash
# Create credential files
echo "your-mega-email@example.com" > ~/.config/opencode/.mega_email
echo "your-mega-password" > ~/.config/opencode/.mega_password
```

**Option B: Set environment variables directly**
```bash
export MEGA_EMAIL="your-mega-email@example.com"
export MEGA_PASSWORD="your-mega-password"
```

### 3. Configure OpenCode (if not already done)

The MCP server is already configured in your `opencode.json` file. If you need to add it manually:

```json
{
  "name": "mega",
  "type": "local",
  "command": ["node", "/data/home/mega-mcp/index.js"],
  "env": {
    "MEGA_EMAIL": "{file:~/.config/opencode/.mega_email}",
    "MEGA_PASSWORD": "{file:~/.config/opencode/.mega_password}"
  }
}
```

## Usage

Once configured, you can use the Mega tools in OpenCode like this:

**List files:**
```
mega_list_files
```

**Download a file:**
```
mega_download_file with arguments:
{
  "handle": "1234567890",
  "filename": "myfile.zip"
}
```

**Upload a file:**
```
mega_upload_file with arguments:
{
  "path": "/path/to/your/file.txt"
}
```

**Find a folder:**
```
mega_find_folder with arguments:
{
  "name": "MyDocuments"
}
```

## Troubleshooting

1. **Authentication failed**: Make sure your MEGA_EMAIL and MEGA_PASSWORD are correct
2. **Network issues**: Mega requires a stable internet connection
3. **Large files**: The server uses streaming for uploads/downloads

## File Locations

- Server code: `/data/home/mega-mcp/index.js`
- Package.json: `/data/home/mega-mcp/package.json`
- Credentials: `~/.config/opencode/.mega_email` and `~/.config/opencode/.mega_password`
- OpenCode config: `/data/home/opencode.json`

## Security Notes

- Credentials are stored in plain text files. Make sure to set proper file permissions:
  ```bash
  chmod 600 ~/.config/opencode/.mega_email
  chmod 600 ~/.config/opencode/.mega_password
  ```
- Never share these credential files
- Consider using Mega's 2FA for additional security