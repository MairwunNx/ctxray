import { expect, test } from "bun:test";
import { claudeMcpProblems, cursorMcpProblems } from "./mcp-config.ts";

const fileOf = (path: string, raw: Record<string, unknown>) => ({
  path,
  text: JSON.stringify(raw, null, 2),
  section: "mcpServers",
});
const cursor = (bad: unknown) => {
  const servers = { good: { command: "bun", args: ["srv.ts"] }, bad };
  return cursorMcpProblems(servers, fileOf(".cursor/mcp.json", { mcpServers: servers })).map(
    ({ key, line, params }) => [key, line, params["name"], params["field"], params["expected"]],
  );
};

// Each one took every server of the file away in Cursor CLI 2026.12.04, the good one too.
test.each<[string, Record<string, unknown>, string, string]>([
  ["an unknown type", { type: "local", command: "bun" }, "type", '"stdio" | "http" | "sse"'],
  ["a number in args", { command: "bun", args: ["srv.ts", 1] }, "args", "string[]"],
  ["args as one string", { command: "bun", args: "srv.ts" }, "args", "string[]"],
  ["a number in env", { command: "bun", env: { X: 1 } }, "env", "Record<string, string>"],
  ["a number in headers", { url: "http://x/mcp", headers: { X: 1 } }, "headers", "Record<string, string>"],
  ["an unknown executionTarget", { command: "bun", executionTarget: "cloud" }, "executionTarget", '"box" | "desktop"'],
  ["an unknown skills", { command: "bun", skills: "yes" }, "skills", '"approve" | "auto" | "disabled"'],
  ["enabledTools as a string", { command: "bun", enabledTools: "find" }, "enabledTools", "string[]"],
  ["a number in cwd", { command: "bun", cwd: 1 }, "cwd", "string"],
  ["a number in envFile", { command: "bun", envFile: 1 }, "envFile", "string"],
  ["an unknown placement", { url: "http://x/mcp", placement: "edge" }, "placement", '"server" | "client"'],
  ["auth as a string", { url: "http://x/mcp", auth: "x" }, "auth", "object"],
  ["type stdio with only a url", { type: "stdio", url: "http://x/mcp" }, "command", "string"],
  ["type http with only a command", { type: "http", command: "bun" }, "url", "string"],
  ["a number as command", { command: 1 }, "command", "string"],
])("Cursor CLI drops the file for %s", (_, bad, field, expected) => {
  expect(cursor(bad)).toEqual([["lint.mcpConfigCursor", 9, "bad", field, expected]]);
});

test.each<[string, unknown]>([
  ["no command and no url", { args: ["x"] }],
  ["a server that isn't an object", "bun srv.ts"],
])("Cursor CLI drops the file for a server with %s", (_, bad) => {
  expect(cursor(bad)).toEqual([["lint.mcpTransportFile", 9, "bad", undefined, undefined]]);
});

// Each one loaded with the rest of the file in the same runs.
test.each<[string, Record<string, unknown>]>([
  ["startupTimeoutSec as a string", { command: "bun", startupTimeoutSec: "30" }],
  ["a negative startupTimeoutSec", { command: "bun", startupTimeoutSec: -5 }],
  ["a key Cursor doesn't know", { command: "bun", foo: 1 }],
  ["disabled", { command: "bun", disabled: true }],
  ["a url without type", { url: "http://x/mcp" }],
  ["type http", { type: "http", url: "http://x/mcp" }],
  ["type sse", { type: "sse", url: "http://x/mcp" }],
  ["type stdio", { type: "stdio", command: "bun", args: ["a"], env: { A: "b" } }],
  ["a bad command beside a good url", { command: 1, url: "http://x/mcp" }],
])("Cursor CLI keeps the file with %s", (_, server) => {
  expect(cursor(server)).toEqual([]);
});

const claude = (raw: Record<string, unknown>) =>
  claudeMcpProblems(raw, fileOf(".mcp.json", raw)).map(({ key, line, params }) => [String(key), line, params]);

// Claude Code 2.1.337 left out each of these servers in a `-p` run and kept the other.
test.each<[string, Record<string, unknown>, string, Record<string, string>]>([
  ["an unknown type", { type: "local", command: "bun" }, "lint.mcpConfigType", { name: "bad", type: "local" }],
  ["a url without type", { url: "http://x/mcp" }, "lint.mcpConfigUrl", { name: "bad" }],
])("Claude Code drops a server with %s", (_, bad, key, params) => {
  expect(claude({ mcpServers: { good: { command: "bun" }, bad } })).toEqual([[key, 6, params]]);
});

test.each<[string, Record<string, unknown>]>([
  ["type stdio", { type: "stdio", command: "bun" }],
  ["type http", { type: "http", url: "http://x/mcp" }],
  ["type sse", { type: "sse", url: "http://x/mcp" }],
  ["type ws", { type: "ws", url: "ws://x/mcp" }],
  ["a command and a url", { command: "bun", url: "http://x/mcp" }],
])("Claude Code starts a server with %s", (_, server) => {
  expect(claude({ mcpServers: { one: server } })).toEqual([]);
});

test("Claude Code loads no server from servers", () => {
  expect(claude({ servers: { one: { command: "bun" } } })).toEqual([["lint.mcpConfigKey", 2, {}]]);
});

test("servers beside mcpServers is just a key Claude Code skips", () => {
  expect(claude({ mcpServers: { one: { command: "bun" } }, servers: {} })).toEqual([]);
});
