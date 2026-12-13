// biome-ignore-all lint/suspicious/noTemplateCurlyInString: a harness's variable syntax is what these tests feed in
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { launchClaudeCode } from "../claude-code/launch.ts";
import { launchCodex } from "../codex/launch.ts";
import { launchCursorCli } from "../cursor/launch.ts";
import { launchGeminiCli } from "../gemini-cli/launch.ts";
import { launchOpencode } from "../opencode/launch.ts";
import type { Launch, LaunchContext } from "./model.ts";

const root = mkdtempSync(join(tmpdir(), "ctxray-mcp-forward-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const routing = {
  shim: async (name: string, command: readonly unknown[]) => ["ctxray", "__mcp-shim", name, "--", ...command],
  remote: (name: string, url: string) => `http://127.0.0.1:1/m/${name}?to=${url}`,
};
const SHELL = { U: "http://u", T: "token-1234", A: "arg-value", OTHER: "not-named", PATH: "/user/bin" };

const files = (dir: string, entries: Record<string, string>) => {
  for (const [path, text] of Object.entries(entries)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};

let count = 0;
// A run's copy with the project's files, and the user's own project and HOME with theirs.
const contextOf = (project: Record<string, string>, user: Record<string, string> = {}, shell = SHELL) => {
  const run = join(root, `run-${++count}`);
  const dirs = { root: run, work: join(run, "work"), home: join(run, "home"), tmp: "", bin: "", logs: "" };
  mkdirSync(dirs.home, { recursive: true });
  mkdirSync(dirs.work, { recursive: true });
  mkdirSync(join(run, "user", "project"), { recursive: true });
  files(dirs.work, project);
  files(join(run, "user"), user);
  const env = { ...shell, HOME: join(run, "user") };
  const context: LaunchContext = {
    dirs,
    cwd: "",
    prompt: "",
    model: "m",
    provider: undefined,
    baseUrl: "",
    env: { PATH: "/run/bin" },
    ...routing,
    user: undefined,
    shell: { env, project: join(run, "user", "project") },
  };
  return context;
};
const json = (key: string, entry: Record<string, unknown>) => JSON.stringify({ [key]: { s: entry } });

type Launcher = (context: LaunchContext) => Promise<Launch>;
const claude: Launcher = (context) => launchClaudeCode("claude", context);
const cursor: Launcher = (context) => launchCursorCli("agent", context);
const gemini: Launcher = (context) => launchGeminiCli("gemini", context);
const opencode: Launcher = (context) => launchOpencode("opencode", context);
const codex: Launcher = (context) => launchCodex("codex", context);

// Each harness's own config and syntax: the variables its entries name reach the harness, nothing else does, and
// PATH stays the run's.
test.each<[string, Launcher, Record<string, string>, Record<string, string>]>([
  [
    "Claude Code",
    claude,
    { ".mcp.json": json("mcpServers", { url: "${U}/mcp", headers: { X: "${T}" }, args: ["${PATH}"] }) },
    { U: "http://u", T: "token-1234" },
  ],
  [
    "Cursor CLI",
    cursor,
    { ".cursor/mcp.json": json("mcpServers", { command: "x", args: ["${env:A}"], env: { K: "${T}" } }) },
    { A: "arg-value", T: "token-1234" },
  ],
  [
    "Gemini CLI",
    gemini,
    { ".gemini/settings.json": json("mcpServers", { httpUrl: "$U/mcp", headers: { X: "${T}" } }) },
    { U: "http://u", T: "token-1234" },
  ],
  [
    "OpenCode",
    opencode,
    { "opencode.json": json("mcp", { type: "remote", url: "{env:U}/mcp", headers: { X: "{env:T}" } }) },
    { U: "http://u", T: "token-1234" },
  ],
  [
    "Codex",
    codex,
    {
      ".codex/config.toml":
        '[mcp_servers.s]\nurl = "http://h/mcp"\nbearer_token_env_var = "T"\nenv_http_headers = { X = "U" }\n',
    },
    { T: "token-1234", U: "http://u" },
  ],
  ["a server none of them names", claude, { ".mcp.json": json("mcpServers", { url: "http://h/mcp" }) }, {}],
])("%s", async (_, launch, project, expected) => {
  const context = contextOf(project);
  const result = await launch(context);
  expect(result.forwarded).toEqual(expected);
  expect(result.env["OTHER"]).toBeUndefined();
});

test("without the user's shell nothing comes along", async () => {
  const context = { ...contextOf({ ".mcp.json": json("mcpServers", { url: "${U}/mcp" }) }), shell: undefined };
  expect((await claude(context)).forwarded).toEqual({});
});

test("the user's own servers count too", async () => {
  const context = contextOf({}, { ".claude.json": json("mcpServers", { url: "${U}/mcp" }) });
  const home = context.shell?.env["HOME"] ?? "";
  const user = { home, env: context.shell?.env ?? {}, project: context.shell?.project ?? "" };
  expect((await claude({ ...context, user })).forwarded).toEqual({ U: "http://u" });
});

// Gemini CLI reads the .env it finds for the user, up from their project, then their home. The shell wins.
describe("Gemini CLI's .env of the user", () => {
  const settings = { ".gemini/settings.json": json("mcpServers", { httpUrl: "${V}/mcp" }) };
  test.each<[string, Record<string, string>, Record<string, string>, Record<string, string>]>([
    ["~/.env", { ".env": "V=http://home-env" }, {}, { V: "http://home-env" }],
    ["~/.gemini/.env before ~/.env", { ".gemini/.env": "V=http://g", ".env": "V=http://e" }, {}, { V: "http://g" }],
    ["the project's .env before home", { "project/.env": "V=http://p", ".env": "V=http://e" }, {}, { V: "http://p" }],
    ["the shell wins", { ".env": "V=http://home-env" }, { V: "http://shell" }, { V: "http://shell" }],
  ])("%s", async (_, user, shell, expected) => {
    expect((await gemini(contextOf(settings, user, { ...SHELL, ...shell }))).forwarded).toEqual(expected);
  });
});
