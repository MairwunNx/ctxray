import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { launchCodex } from "../codex/launch.ts";
import { launchCursorCli } from "../cursor/launch.ts";
import { launchGeminiCli } from "../gemini-cli/launch.ts";
import { cursorMcpProblems } from "../mcp-config.ts";
import { routeEntry } from "./mcp-route.ts";
import type { LaunchContext } from "./model.ts";
import { parseUserMcp } from "./user-mcp.ts";

const root = mkdtempSync(join(tmpdir(), "ctxray-mcp-route-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const routing = {
  shim: async (name: string, command: readonly unknown[]) => ["ctxray", "__mcp-shim", name, "--", ...command],
  remote: (name: string, url: string) => `http://127.0.0.1:1/m/${name}?to=${url}`,
};

describe("routeEntry", () => {
  test.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    [
      "a command and its args, with the rest kept",
      { command: "npx", args: ["-y", "server"], env: { TOKEN: "x" } },
      { command: "ctxray", args: ["__mcp-shim", "s", "--", "npx", "-y", "server"], env: { TOKEN: "x" } },
    ],
    [
      "OpenCode's command array",
      { type: "local", command: ["bun", "server.ts"] },
      { type: "local", command: ["ctxray", "__mcp-shim", "s", "--", "bun", "server.ts"] },
    ],
    [
      "a remote server",
      { url: "https://mcp.corp/sse", headers: { a: "b" } },
      { url: "http://127.0.0.1:1/m/s?to=https://mcp.corp/sse", headers: { a: "b" } },
    ],
    [
      "Gemini CLI's httpUrl",
      { httpUrl: "https://mcp.corp" },
      { httpUrl: "http://127.0.0.1:1/m/s?to=https://mcp.corp" },
    ],
    // What the harness refuses it refuses behind the shim too: the entry keeps its shape (TASK-37).
    [
      "a number in args stays a number",
      { command: "bun", args: ["server.ts", 1] },
      { command: "ctxray", args: ["__mcp-shim", "s", "--", "bun", "server.ts", 1] },
    ],
    [
      "a number in OpenCode's command stays a number",
      { type: "local", command: ["bun", 1] },
      { type: "local", command: ["ctxray", "__mcp-shim", "s", "--", "bun", 1] },
    ],
    [
      "args as a string leave the server as written",
      { command: "bun", args: "server.ts" },
      { command: "bun", args: "server.ts" },
    ],
    ["args as null leave the server as written", { command: "bun", args: null }, { command: "bun", args: null }],
  ])("%s", async (_, entry, expected) => {
    expect(await routeEntry(routing, "s", entry, (text) => text)).toEqual(expected);
  });
});

let count = 0;
const contextOf = (files: Record<string, string>): LaunchContext => {
  const run = join(root, `run-${++count}`);
  const dirs = { root: run, work: join(run, "work"), home: join(run, "home"), tmp: "", bin: "", logs: "" };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dirs.work, path)), { recursive: true });
    writeFileSync(join(dirs.work, path), text);
  }
  return {
    dirs,
    cwd: "",
    prompt: "",
    model: "m",
    provider: undefined,
    baseUrl: "",
    env: {},
    ...routing,
    user: undefined,
  };
};

test("Cursor CLI with a number in args still finds a file it loads no server from", async () => {
  const servers = { good: { command: "bun", args: ["good.ts"] }, bad: { command: "bun", args: ["bad.ts", 1] } };
  const context = contextOf({ ".cursor/mcp.json": JSON.stringify({ mcpServers: servers }) });
  await launchCursorCli("agent", context);
  const text = readFileSync(join(context.dirs.work, ".cursor/mcp.json"), "utf8");
  const routed = JSON.parse(text).mcpServers;
  expect(routed.good.command).toBe("ctxray");
  const file = { path: ".cursor/mcp.json", text, section: "mcpServers" };
  expect(cursorMcpProblems(routed, file).map(({ key, params }) => [key, params["name"]])).toEqual([
    ["lint.mcpConfigCursor", "bad"],
  ]);
});

test.each<[string, string, string[]]>([
  ["args as a string get no override, so Codex refuses the file", 'args = "bad.ts"', ["good"]],
  ["a number in args stays in the override", 'args = ["bad.ts", 1]', ["good", "bad"]],
])("Codex: %s", async (_, args, overridden) => {
  const toml = `[mcp_servers.good]\ncommand = "bun"\nargs = ["good.ts"]\n\n[mcp_servers.bad]\ncommand = "bun"\n${args}\n`;
  const { command } = await launchCodex("codex", contextOf({ ".codex/config.toml": toml }));
  const keys = command.filter((part) => /^mcp_servers\.\w+\.args=/.test(part));
  expect(keys.map((part) => part.split(".")[1])).toEqual(overridden);
  if (overridden.includes("bad")) expect(keys[1]).toEndWith('"bad.ts",1]');
});

describe("Gemini CLI's settings", () => {
  test.each<[string, string, boolean]>([
    ["comments", '{\n  // note\n  "a": "x // y", /* z */ "b": 1\n}', true],
    ["a trailing comma", '{"mcpServers": {"s": {"command": "x",}}}', false],
  ])("%s", (_, text, read) => {
    const parse = () => parseUserMcp("gemini-cli", text);
    if (read) expect(parse()).toEqual({ a: "x // y", b: 1 });
    else expect(parse).toThrow();
  });

  test("a file Gemini CLI stops on stays as written", async () => {
    const text = '{"mcpServers": {"s": {"command": "x", "args": ["a",]}}}';
    const context = contextOf({ ".gemini/settings.json": text });
    await launchGeminiCli("gemini", context);
    expect(readFileSync(join(context.dirs.work, ".gemini/settings.json"), "utf8")).toBe(text);
  });
});
