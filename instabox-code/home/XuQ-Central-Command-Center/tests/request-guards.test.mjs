import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const loadGuards = async () => {
  const source = await readFile(new URL("../src/security/request-guards.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
};

test("CSRF guard accepts only JSON mutations from the exact request origin", async () => {
  const { isSameOriginJson } = await loadGuards();
  const url = new URL("https://command.example/api/tasks");
  const valid = new Request(url, {
    method: "POST",
    headers: { Origin: url.origin, "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Task" })
  });
  assert.equal(isSameOriginJson(valid, url), true);

  for (const headers of [
    { "Content-Type": "application/json" },
    { Origin: "https://attacker.example", "Content-Type": "application/json" },
    { Origin: "null", "Content-Type": "application/json" },
    { Origin: url.origin, "Content-Type": "text/plain" },
    { Origin: url.origin, "Content-Type": "application/x-www-form-urlencoded" },
    { Origin: url.origin, "Content-Type": "application/jsonp" }
  ]) {
    const request = new Request(url, { method: "POST", headers, body: "{}" });
    assert.equal(isSameOriginJson(request, url), false);
  }
});

test("request body guard accepts bounded and empty bodies", async () => {
  const { hasBoundedJsonBody } = await loadGuards();
  assert.equal(await hasBoundedJsonBody(new Request("https://command.example/api/tasks", {
    method: "POST", body: "{}"
  })), true);
  assert.equal(await hasBoundedJsonBody(new Request("https://command.example/api/tasks", {
    method: "POST"
  })), true);
  assert.equal(await hasBoundedJsonBody(new Request("https://command.example/api/tasks", {
    method: "POST", body: "12345"
  }), 5), true);
});

test("request body guard rejects declared oversized or malformed lengths", async () => {
  const { hasBoundedJsonBody } = await loadGuards();
  const oversized = new Request("https://command.example/api/tasks", {
    method: "POST", headers: { "Content-Length": "1048577" }, body: "{}"
  });
  assert.equal(await hasBoundedJsonBody(oversized), false);

  const malformed = new Request("https://command.example/api/tasks", {
    method: "POST", headers: { "Content-Length": "-1" }, body: "{}"
  });
  assert.equal(await hasBoundedJsonBody(malformed), false);
});

test("request body guard counts actual UTF-8 bytes and rejects oversized streamed content", async () => {
  const { hasBoundedJsonBody } = await loadGuards();
  const exact = new Request("https://command.example/api/tasks", {
    method: "POST", body: "éé"
  });
  assert.equal(await hasBoundedJsonBody(exact, 4), true);

  const tooLarge = new Request("https://command.example/api/tasks", {
    method: "POST", body: "ééx"
  });
  assert.equal(await hasBoundedJsonBody(tooLarge, 4), false);
});
