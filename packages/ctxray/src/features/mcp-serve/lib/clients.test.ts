import { expect, test } from "bun:test";
import { clientHarness } from "./clients.ts";

const initialize = (name: unknown) => ({ method: "initialize", params: { clientInfo: { name, version: "1.0.0" } } });

test.each<[unknown, string | undefined]>([
  ["claude-code", "claude-code"],
  ["codex-mcp-client", "codex"],
  ["gemini-cli-mcp-client", "gemini-cli"],
  ["opencode", "opencode"],
  ["Cursor", "cursor-cli"],
  ["claude-ai", undefined],
  ["Visual Studio Code", undefined],
  ["toString", undefined],
  [42, undefined],
])("client %p is %p", (name, harness) => {
  expect<string | undefined>(clientHarness(initialize(name))).toBe(harness);
});

test.each([
  ["a message other than initialize", { method: "tools/list", params: { clientInfo: { name: "codex-mcp-client" } } }],
  ["initialize without clientInfo", { method: "initialize", params: {} }],
  ["initialize without params", { method: "initialize" }],
  ["null", null],
  ["a number", 5],
])("%s names no harness", (_, message) => {
  expect(clientHarness(message)).toBeUndefined();
});
