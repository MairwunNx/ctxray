import { type Problem, problem } from "./inventory.ts";
import { lineOf, type McpFile } from "./mcp-names.ts";

export type Check = readonly [ok: (value: unknown) => boolean, expected: string];

export const text = (value: unknown) => typeof value === "string";
export const texts = (value: unknown) => Array.isArray(value) && value.every(text);
export const object = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);
export const textMap = (value: unknown) => object(value) && Object.values(value as object).every(text);
export const oneOf = (...values: readonly string[]): Check => [
  (value) => values.includes(value as string),
  values.map((one) => JSON.stringify(one)).join(" | "),
];

// The schema Cursor CLI 2026.12.04 reads a .cursor/mcp.json with (5323.index.js): a server runs over stdio or
// over HTTP, and the fields each takes. Keys it doesn't know it drops, `startupTimeoutSec` it takes in any form.
const SHARED: Record<string, Check> = {
  executionTarget: oneOf("box", "desktop"),
  enabledTools: [texts, "string[]"],
  skills: oneOf("approve", "auto", "disabled"),
};
const STDIO: Record<string, Check> = {
  command: [text, "string"],
  args: [texts, "string[]"],
  env: [textMap, "Record<string, string>"],
  envFile: [text, "string"],
  cwd: [text, "string"],
  ...SHARED,
};
const HTTP: Record<string, Check> = {
  url: [text, "string"],
  headers: [textMap, "Record<string, string>"],
  auth: [object, "object"],
  tls: [object, "object"],
  placement: oneOf("server", "client"),
  ...SHARED,
};
const CURSOR_TYPE = oneOf("stdio", "http", "sse");

// The first field of a server that breaks the schema, with what Cursor expects there. `command` and `url`
// are required, the other fields optional.
export const brokenField = (server: Record<string, unknown>, schema: Record<string, Check>, required: string) => {
  const broken = Object.entries(schema).find(
    ([field, [ok]]) => (field === required || server[field] !== undefined) && !ok(server[field]),
  );
  return broken && { field: broken[0], expected: broken[1][1] };
};

const cursorBroken = (server: Record<string, unknown>) => {
  const { type } = server;
  if (type !== undefined && !CURSOR_TYPE[0](type)) return { field: "type", expected: CURSOR_TYPE[1] };
  const stdio = type === undefined || type === "stdio" ? brokenField(server, STDIO, "command") : undefined;
  const http = type === undefined || type !== "stdio" ? brokenField(server, HTTP, "url") : undefined;
  if (type === "stdio") return stdio;
  if (type !== undefined) return http;
  // Without a type a server passes as either one: Cursor tries stdio, then HTTP.
  if (!stdio || !http) return undefined;
  if (server["command"] === undefined && server["url"] === undefined) return "transport";
  return server["command"] !== undefined && !text(server["url"]) ? stdio : http;
};

// `mcp-config`: Cursor CLI checks the whole .cursor/mcp.json against its schema, and when one server breaks it,
// it loads no server from the file and says nothing (2026.12.04). A server with neither command nor url breaks
// it too: `mcp-transport` reports that one.
export const cursorMcpProblems = (servers: Record<string, unknown>, file: McpFile): Problem[] =>
  Object.entries(servers).flatMap(([name, value]) => {
    const broken = cursorBroken(object(value) ? (value as Record<string, unknown>) : {});
    if (broken === undefined) return [];
    const line = lineOf(file, name);
    if (broken === "transport") return [problem("lint.mcpTransportFile", "error", file.path, { name }, line)];
    return [problem("lint.mcpConfigCursor", "error", file.path, { name, ...broken }, line)];
  });

const CLAUDE_TYPES = ["stdio", "sse", "http", "ws"];

// `mcp-config`: what Claude Code 2.1.337 drops from .mcp.json without a word in a `-p` run. A server with a
// type it doesn't know or with a url and no type (it then starts a stdio server without a command), and every
// server under `servers` instead of `mcpServers`.
export const claudeMcpProblems = (raw: Record<string, unknown>, file: McpFile): Problem[] => {
  if (raw["mcpServers"] === undefined && object(raw["servers"])) {
    const line = file.text.split("\n").findIndex((one) => one.trimStart().startsWith('"servers"'));
    return [problem("lint.mcpConfigKey", "error", file.path, {}, line === -1 ? undefined : line + 1)];
  }
  const servers = object(raw["mcpServers"]) ? (raw["mcpServers"] as Record<string, unknown>) : {};
  return Object.entries(servers).flatMap(([name, value]) => {
    const server = object(value) ? (value as Record<string, unknown>) : {};
    const { type, command, url } = server;
    if (type !== undefined && !CLAUDE_TYPES.includes(type as string))
      return [problem("lint.mcpConfigType", "error", file.path, { name, type: String(type) }, lineOf(file, name))];
    if (type === undefined && !text(command) && text(url))
      return [problem("lint.mcpConfigUrl", "error", file.path, { name }, lineOf(file, name))];
    return [];
  });
};
