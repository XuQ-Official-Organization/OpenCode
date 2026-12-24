import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Storage, File } from "megajs";
import fs from "fs";

const MEGA_EMAIL = process.env.MEGA_EMAIL;
const MEGA_PASSWORD = process.env.MEGA_PASSWORD;

let storage = null;

async function getStorage() {
  if (!storage && MEGA_EMAIL && MEGA_PASSWORD) {
    return new Promise((resolve, reject) => {
      storage = new Storage({
        username: MEGA_EMAIL,
        password: MEGA_PASSWORD,
      });
      
      storage.on("ready", () => resolve(storage));
      storage.on("error", (e) => {
        console.error("Mega storage error:", e.message);
        reject(e);
      });
    });
  }
  return storage;
}

const server = new Server(
  {
    name: "mega-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "mega_list_files",
        description: "List files in your Mega cloud storage",
        inputSchema: {
          type: "object",
          properties: {
            handle: {
              type: "string",
              description: "Optional parent folder handle (0 for root), defaults to 0",
            },
          },
        },
      },
      {
        name: "mega_download_file",
        description: "Download a file from Mega cloud storage",
        inputSchema: {
          type: "object",
          properties: {
            handle: {
              type: "string",
              description: "File handle from mega_list_files",
            },
            filename: {
              type: "string",
              description: "Local filename to save as (saved to current working directory)",
            },
          },
          required: ["handle", "filename"],
        },
      },
      {
        name: "mega_upload_file",
        description: "Upload a file to Mega cloud storage",
        inputSchema: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Local file path to upload",
            },
            folderHandle: {
              type: "string",
              description: "Optional parent folder handle (defaults to root)",
            },
          },
          required: ["path"],
        },
      },
      {
        name: "mega_delete_file",
        description: "Delete a file or folder from Mega cloud storage",
        inputSchema: {
          type: "object",
          properties: {
            handle: {
              type: "string",
              description: "File/folder handle to delete",
            },
          },
          required: ["handle"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    const store = await getStorage();

    if (!store) {
      throw new Error("Mega storage not authenticated. Set MEGA_EMAIL and MEGA_PASSWORD environment variables.");
    }

    switch (name) {
      case "mega_list_files": {
        const handle = args?.handle || "0";
        const files = await new Promise((resolve, reject) => {
          const results = [];
          
          store.getNodesByHandle(handle, (err, nodes) => {
            if (err) {
              reject(new Error(`Failed to list files: ${err.message}`));
              return;
            }
            
            if (nodes && typeof nodes === "object") {
              for (const key in nodes) {
                const node = nodes[key];
                results.push({
                  handle: key,
                  name: node.name || node.n,
                  size: node.size || node.s || 0,
                  type: node.type === "folder" || node.h === "D" ? "folder" : "file",
                  modified: node.mod || node.ts,
                });
              }
            }
            resolve(results);
          });
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(files, null, 2),
            },
          ],
        };
      }

      case "mega_download_file": {
        const { handle, filename } = args;
        
        await new Promise((resolve, reject) => {
          const dlFile = new File({ handle: BigInt(handle) });
          
          dlFile.on("progress", () => {
            // Progress tracking
          });
          
          dlFile.on("error", (e) => {
            reject(e);
          });
          
          dlFile.download(filename, (err) => {
            if (err) {
              reject(err);
            } else {
              resolve(true);
            }
          });
        });

        return {
          content: [
            {
              type: "text",
              text: `Successfully downloaded file to ${filename}`,
            },
          ],
        };
      }

      case "mega_upload_file": {
        const { path, folderHandle } = args;
        
        if (!fs.existsSync(path)) {
          throw new Error(`File not found: ${path}`);
        }
        
        const content = fs.readFileSync(path);
        const result = await new Promise((resolve, reject) => {
          store.uploadFile(content, {
            name: path.split("/").pop(),
            parent: folderHandle || 0,
          }, (err, result) => {
            if (err) {
              reject(err);
            } else {
              resolve(result);
            }
          });
        });

        return {
          content: [
            {
              type: "text",
              text: `Successfully uploaded file: ${path}\nFile ID: ${result?.fingerprint || result?.handle}`,
            },
          ],
        };
      }

      case "mega_delete_file": {
        const { handle } = args;
        
        await new Promise((resolve, reject) => {
          store.rm(handle, (err) => {
            if (err) {
              reject(err);
            } else {
              resolve(true);
            }
          });
        });
        
        return {
          content: [
            {
              type: "text",
              text: `Successfully deleted file with handle ${handle}`,
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
server.connect(transport);