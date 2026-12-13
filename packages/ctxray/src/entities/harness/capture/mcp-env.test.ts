// biome-ignore-all lint/suspicious/noTemplateCurlyInString: a harness's variable syntax is what these tests feed in
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { launchClaudeCode } from "../claude-code/launch.ts";
import { launchCodex } from "../codex/launch.ts";
import { launchCursorCli } from "../cursor/launch.ts";
import { geminiDotenv, parseDotenv } from "../gemini-cli/dotenv.ts";
import { launchGeminiCli } from "../gemini-cli/launch.ts";
import { launchOpencode } from "../opencode/launch.ts";
import { expandFor } from "./mcp-env.ts";
import { routeEntry } from "./mcp-route.ts";
import { createMcpVars } from "./mcp-vars.ts";
import type { LaunchContext } from "./model.ts";

const root = mkdtempSync(join(tmpdir(), "ctxray-mcp-env-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const SET = { V: "http://h", T: "tok", EMPTY: "" };

// What each harness made of a url on the versions of TASK-39.
describe("expandFor", () => {
  test.each<[HarnessId, string, string]>([
    ["claude-code", "${V}/mcp", "http://h/mcp"],
    ["claude-code", "$V/mcp", "$V/mcp"],
    ["claude-code", "${env:V}/mcp", "${env:V}/mcp"],
    ["claude-code", "{env:V}/mcp", "{env:V}/mcp"],
    ["claude-code", "${NONE}/mcp", "${NONE}/mcp"],
    ["claude-code", "${NONE:-http://d}/mcp", "http://d/mcp"],
    ["claude-code", "${EMPTY:-http://d}/mcp", "/mcp"],
    ["cursor-cli", "${V}/mcp", "http://h/mcp"],
    ["cursor-cli", "${env:V}/mcp", "http://h/mcp"],
    ["cursor-cli", "$V/mcp", "$V/mcp"],
    ["cursor-cli", "{env:V}/mcp", "{env:V}/mcp"],
    ["cursor-cli", "${env:NONE}/mcp", "${env:NONE}/mcp"],
    ["cursor-cli", "${NONE:-http://d}/mcp", "http://d/mcp"],
    ["cursor-cli", "${EMPTY:-http://d}/mcp", "/mcp"],
    ["gemini-cli", "${V}/mcp", "http://h/mcp"],
    ["gemini-cli", "$V/mcp", "http://h/mcp"],
    ["gemini-cli", "${env:V}/mcp", "${env:V}/mcp"],
    ["gemini-cli", "{env:V}/mcp", "{env:V}/mcp"],
    ["gemini-cli", "http://h/${NONE}", "http://h/${NONE}"],
    ["gemini-cli", "${NONE:-http://d}/mcp", "http://d/mcp"],
    ["gemini-cli", "${EMPTY:-http://d}/mcp", "http://d/mcp"],
    ["opencode", "{env:V}/mcp", "http://h/mcp"],
    ["opencode", "${env:V}/mcp", "$http://h/mcp"],
    ["opencode", "${V}/mcp", "${V}/mcp"],
    ["opencode", "http://h/{env:NONE}", "http://h/"],
    ["codex", "${V}/mcp", "${V}/mcp"],
    ["codex", "$V/mcp", "$V/mcp"],
  ])("%s: %s", (harness, url, expected) => {
    expect(expandFor(harness, SET)(url)).toBe(expected);
  });
});

const routing = {
  shim: async (name: string, command: readonly unknown[]) => ["ctxray", "__mcp-shim", name, "--", ...command],
  remote: (name: string, url: string) => `http://127.0.0.1:1/m/${name}?to=${url}`,
};

describe("routeEntry with variables", () => {
  test.each<[string, string, string]>([
    [
      "a variable the harness fills in goes to the proxy filled in",
      "${V}/mcp",
      "http://127.0.0.1:1/m/s?to=http://h/mcp",
    ],
    ["a url that is no URL after that stays as written", "${NONE}/mcp", "${NONE}/mcp"],
    [
      "a variable left in a URL's path still goes through the proxy",
      "http://h/${NONE}",
      "http://127.0.0.1:1/m/s?to=http://h/${NONE}",
    ],
  ])("%s", async (_, url, expected) => {
    const routed = await routeEntry(routing, "s", { type: "http", url }, createMcpVars("claude-code", SET));
    expect(routed["url"]).toBe(expected);
  });
});

let count = 0;
const contextOf = (files: Record<string, string>, env: Record<string, string>): LaunchContext => {
  const run = join(root, `run-${++count}`);
  const dirs = { root: run, work: join(run, "work"), home: join(run, "home"), tmp: "", bin: "", logs: "" };
  mkdirSync(dirs.home, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dirs.work, path)), { recursive: true });
    writeFileSync(join(dirs.work, path), text);
  }
  return { dirs, cwd: "", prompt: "", model: "m", provider: undefined, baseUrl: "", env, ...routing, user: undefined };
};
const json = (key: string, entry: Record<string, unknown>) => JSON.stringify({ [key]: { remote: entry } });
const read = (context: LaunchContext, path: string) => JSON.parse(readFileSync(join(context.dirs.work, path), "utf8"));
const PROXIED = "http://127.0.0.1:1/m/remote?to=http://h/mcp";

// Each harness's own config and way of writing a variable, through its launch: the proxy gets the address the
// harness would reach.
type Launcher = (context: LaunchContext) => Promise<unknown>;
test.each<[string, Record<string, string>, Launcher, string, string[], Record<string, string>]>([
  [
    "Claude Code",
    { ".mcp.json": json("mcpServers", { type: "http", url: "${V}/mcp" }) },
    (context) => launchClaudeCode("claude", context),
    ".mcp.json",
    ["mcpServers", "remote", "url"],
    SET,
  ],
  [
    "Cursor CLI",
    { ".cursor/mcp.json": json("mcpServers", { url: "${env:V}/mcp" }) },
    (context) => launchCursorCli("agent", context),
    ".cursor/mcp.json",
    ["mcpServers", "remote", "url"],
    SET,
  ],
  [
    "Gemini CLI",
    { ".gemini/settings.json": json("mcpServers", { httpUrl: "$V/mcp" }) },
    (context) => launchGeminiCli("gemini", context),
    ".gemini/settings.json",
    ["mcpServers", "remote", "httpUrl"],
    SET,
  ],
  [
    "Gemini CLI with the variable in the project's .env",
    { ".gemini/settings.json": json("mcpServers", { httpUrl: "${V}/mcp" }), ".env": "V=http://h\n" },
    (context) => launchGeminiCli("gemini", context),
    ".gemini/settings.json",
    ["mcpServers", "remote", "httpUrl"],
    {},
  ],
  [
    "OpenCode",
    { "opencode.json": json("mcp", { type: "remote", url: "{env:V}/mcp" }) },
    (context) => launchOpencode("opencode", context),
    "opencode.json",
    ["mcp", "remote", "url"],
    SET,
  ],
])("%s", async (_, files, launch, path, keys, env) => {
  const context = contextOf(files, env);
  await launch(context);
  expect(keys.reduce((value, key) => value[key], read(context, path))).toBe(PROXIED);
});

test("Codex takes the url as written, so a variable in it gets no override", async () => {
  const toml = '[mcp_servers.remote]\nurl = "${V}/mcp"\n\n[mcp_servers.plain]\nurl = "http://h/mcp"\n';
  const { command } = await launchCodex("codex", contextOf({ ".codex/config.toml": toml }, SET));
  expect(command.filter((part) => part.startsWith("mcp_servers."))).toEqual([
    `mcp_servers.plain.url="http://127.0.0.1:1/m/plain?to=http://h/mcp"`,
  ]);
});

describe("Gemini CLI's .env", () => {
  test.each<[string, string, Record<string, string>]>([
    ["plain", "A=1\nB = two\n", { A: "1", B: "two" }],
    [
      "export, quotes, and comments",
      "# c\nexport A=\"x # y\" # tail\nB='q'\nC=v # c\n",
      { A: "x # y", B: "q", C: "v" },
    ],
    ["new lines in double quotes", "A=\"1\\n2\"\nB='1\\n2'\n", { A: "1\n2", B: "1\\n2" }],
    ["the last line of a name wins", "A=1\nA=2\n", { A: "2" }],
  ])("%s", (_, text, expected) => {
    expect(parseDotenv(text)).toEqual(expected);
  });

  test.each<[string, Record<string, string>, string | undefined]>([
    [".gemini/.env before .env", { "p/.gemini/.env": "V=gemini", "p/.env": "V=root" }, "gemini"],
    ["a folder above the cwd", { ".env": "V=up" }, "up"],
    ["home last", { "home/.env": "V=home" }, "home"],
    ["none", {}, undefined],
  ])("%s", async (_, files, expected) => {
    const dir = join(root, `dotenv-${++count}`);
    mkdirSync(join(dir, "p", "q"), { recursive: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    expect((await geminiDotenv(join(dir, "p", "q"), join(dir, "home")))["V"]).toBe(expected);
  });
});
