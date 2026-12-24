import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");

test("AI model profile creation requires an exact target-bound owner approval", () => {
  assert.match(api, /authorizeCredentialChange\("ai_provider\.model_profile\.create",\s*"ai_model_profile",\s*connectionId\s*\+\s*":"\s*\+\s*modelKey\)/);
});

test("AI routing profile creation requires an exact target-bound owner approval", () => {
  assert.match(api, /authorizeCredentialChange\("ai_provider\.routing_profile\.create",\s*"ai_routing_profile",\s*routingName\s*\+\s*":"\s*\+\s*primaryModelProfileId\)/);
});

test("MCP server registration requires an endpoint-bound owner approval", () => {
  assert.match(api, /authorizeCredentialChange\("mcp\.server\.create",\s*"mcp_server_endpoint",\s*serverEndpoint\)/);
});

test("MCP tool registration requires a server-and-tool-bound owner approval", () => {
  assert.match(api, /authorizeCredentialChange\("mcp\.tool\.register",\s*"mcp_tool",\s*mcpToolsMatch\[1\]\s*\+\s*":"\s*\+\s*toolName\)/);
});
