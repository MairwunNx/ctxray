import { expect, test } from "bun:test";
import { opencodeMcpProblems } from "./mcp-schema.ts";

const LOCAL = { type: "local", command: ["bun", "srv.ts"] };
const REMOTE = { type: "remote", url: "http://x/mcp" };

const problemsOf = (bad: unknown) => {
  const servers = { good: LOCAL, bad };
  const file = { path: "opencode.json", text: JSON.stringify({ mcp: servers }, null, 2), section: "mcp" };
  const at = file.text.split("\n").findIndex((one) => one.trimStart().startsWith('"bad"')) + 1;
  return opencodeMcpProblems(servers, file).map(({ key, line, params }) => [
    key,
    line === at ? "bad's line" : line,
    params["name"],
    params["field"],
    params["expected"],
  ]);
};

// Each one made OpenCode 1.19.6 refuse its config and exit with code 1, the good server unused.
test.each<[string, unknown, string, string, string]>([
  ["no type beside a command", { command: ["bun"] }, "lint.mcpTransportOpencode", "type", '"local" | "remote"'],
  ["type stdio", { type: "stdio", command: ["bun"] }, "lint.mcpTransportOpencode", "type", '"local" | "remote"'],
  ["a url without type", { url: "http://x/mcp" }, "lint.mcpTransportOpencode", "type", '"local" | "remote"'],
  ["type http", { type: "http", url: "http://x/mcp" }, "lint.mcpTransportOpencode", "type", '"local" | "remote"'],
  ["an empty entry", {}, "lint.mcpTransportOpencode", "type", '"local" | "remote"'],
  [
    "command as one string",
    { type: "local", command: "bun srv.ts" },
    "lint.mcpTransportOpencode",
    "command",
    "string[]",
  ],
  ["a number in command", { type: "local", command: ["bun", 1] }, "lint.mcpTransportOpencode", "command", "string[]"],
  ["type local without command", { type: "local" }, "lint.mcpTransportOpencode", "command", "string[]"],
  ["type remote without url", { type: "remote" }, "lint.mcpTransportOpencode", "url", "string"],
  ["a number as url", { type: "remote", url: 1 }, "lint.mcpTransportOpencode", "url", "string"],
  ["enabled as a string", { ...LOCAL, enabled: "false" }, "lint.mcpConfigOpencode", "enabled", "boolean"],
  [
    "a number in environment",
    { ...LOCAL, environment: { X: 1 } },
    "lint.mcpConfigOpencode",
    "environment",
    "Record<string, string>",
  ],
  ["a number as cwd", { ...LOCAL, cwd: 1 }, "lint.mcpConfigOpencode", "cwd", "string"],
  ["timeout as a string", { ...LOCAL, timeout: "30" }, "lint.mcpConfigOpencode", "timeout", "int > 0"],
  ["a negative timeout", { ...LOCAL, timeout: -5 }, "lint.mcpConfigOpencode", "timeout", "int > 0"],
  ["a zero timeout", { ...REMOTE, timeout: 0 }, "lint.mcpConfigOpencode", "timeout", "int > 0"],
  ["a fractional timeout", { ...LOCAL, timeout: 1.5 }, "lint.mcpConfigOpencode", "timeout", "int > 0"],
  [
    "a number in headers",
    { ...REMOTE, headers: { X: 1 } },
    "lint.mcpConfigOpencode",
    "headers",
    "Record<string, string>",
  ],
  ["oauth true", { ...REMOTE, oauth: true }, "lint.mcpConfigOpencode", "oauth", "false | object"],
  [
    "a number as oauth clientId",
    { ...REMOTE, oauth: { clientId: 1 } },
    "lint.mcpConfigOpencode",
    "oauth.clientId",
    "string",
  ],
  ["a number as oauth scope", { ...REMOTE, oauth: { scope: 1 } }, "lint.mcpConfigOpencode", "oauth.scope", "string"],
  [
    "callbackPort above 65535",
    { ...REMOTE, oauth: { callbackPort: 70000 } },
    "lint.mcpConfigOpencode",
    "oauth.callbackPort",
    "1–65535",
  ],
  [
    "a fractional callbackPort",
    { ...REMOTE, oauth: { callbackPort: 80.5 } },
    "lint.mcpConfigOpencode",
    "oauth.callbackPort",
    "1–65535",
  ],
])("OpenCode won't start with %s", (_, bad, key, field, expected) => {
  expect(problemsOf(bad)).toEqual([[key, "bad's line", "bad", field, expected]]);
});

test.each<[string, unknown]>([
  ["a string", "bun srv.ts"],
  ["null", null],
  ["a list", ["bun"]],
])("OpenCode won't start with %s as an entry", (_, bad) => {
  expect(problemsOf(bad)).toEqual([["lint.mcpEntryOpencode", "bad's line", "bad", undefined, undefined]]);
});

// With a boolean enabled the entry passed as a bare switch: OpenCode started, and only the good server reached the model.
test.each<[string, unknown, string, string]>([
  ["no type", { command: ["bun"], enabled: true }, "type", '"local" | "remote"'],
  ["type stdio", { type: "stdio", command: ["bun"], enabled: false }, "type", '"local" | "remote"'],
  ["a url without type", { url: "http://x/mcp", enabled: true }, "type", '"local" | "remote"'],
  ["command as one string", { type: "local", command: "bun srv.ts", enabled: true }, "command", "string[]"],
  ["a negative timeout", { ...LOCAL, timeout: -5, enabled: true }, "timeout", "int > 0"],
  [
    "a number in environment",
    { ...LOCAL, environment: { X: 1 }, enabled: true },
    "environment",
    "Record<string, string>",
  ],
])("OpenCode drops the server with %s and a boolean enabled", (_, bad, field, expected) => {
  expect(problemsOf(bad)).toEqual([["lint.mcpDroppedOpencode", "bad's line", "bad", field, expected]]);
});

// Each one passed in the same runs.
test.each<[string, unknown]>([
  ["type local", LOCAL],
  ["type remote", REMOTE],
  ["an empty command", { type: "local", command: [] }],
  ["enabled false", { ...LOCAL, enabled: false }],
  ["environment of strings", { ...LOCAL, environment: { X: "1" } }],
  ["a cwd", { ...LOCAL, cwd: "." }],
  ["a positive timeout", { ...LOCAL, timeout: 5000 }],
  ["headers of strings", { ...REMOTE, headers: { X: "1" } }],
  ["oauth false", { ...REMOTE, oauth: false }],
  ["an oauth object", { ...REMOTE, oauth: { clientId: "a", callbackPort: 8080 } }],
  ["an unknown oauth key", { ...REMOTE, oauth: { foo: "a" } }],
  ["a url beside a local command", { ...LOCAL, url: "http://x/mcp" }],
  ["a command beside a remote url", { ...REMOTE, command: ["bun"] }],
  ["env and args, which OpenCode ignores", { ...LOCAL, env: { X: 1 }, args: ["a"] }],
  ["headers and oauth on a local server, ignored", { ...LOCAL, headers: { X: 1 }, oauth: true }],
  ["a url that isn't an address", { type: "remote", url: "not a url" }],
  ["a bare enabled switch", { enabled: false }],
  ["a switch with a type", { type: "local", enabled: true }],
])("OpenCode takes %s", (_, server) => {
  expect(problemsOf(server)).toEqual([]);
});
