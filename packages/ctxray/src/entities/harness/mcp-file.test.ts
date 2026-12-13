import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import type { LaunchContext } from "./capture/model.ts";
import { launchClaudeCode } from "./claude-code/launch.ts";
import { launchCodex } from "./codex/launch.ts";
import { launchCursorCli } from "./cursor/launch.ts";
import { launchGeminiCli } from "./gemini-cli/launch.ts";
import { McpConfigFailure, parseMcpConfig } from "./mcp-file.ts";
import { launchOpencode } from "./opencode/launch.ts";

const SERVERS = '{\n  "mcpServers": {\n    "s": { "command": "x", "args": ["a"] }\n  }\n}';
const COMMENTS = '{\n  // mine\n  "mcpServers": {\n    /* off */ "s": { "command": "x", "args": ["a // b"] }\n  }\n}';
const COMMA = '{\n  "mcpServers": {\n    "s": { "command": "x", "args": ["a",], },\n  },\n}';
const BROKEN = '{\n  "mcpServers": {\n    "s": { "command": "x", "args": ["a"] }\n  }';
const TOML = '[mcp_servers.s]\ncommand = "x"\nargs = ["a"]\n';

const outcome = (harness: HarnessId, text: string) => {
  try {
    return Object.keys(parseMcpConfig(harness, text, "f")).join(",") || "nothing";
  } catch (error) {
    return error instanceof McpConfigFailure ? error.key : String(error);
  }
};

// What each harness made of its MCP config on the versions of TASK-40: the servers it loaded, a file it took as
// empty, or the reason it won't load the file.
describe("each harness reads its MCP config its own way", () => {
  test.each<[HarnessId, string, string, string]>([
    ["claude-code", "plain JSON", SERVERS, "mcpServers"],
    ["claude-code", "comments", COMMENTS, "capture.mcpComments"],
    ["claude-code", "trailing commas", COMMA, "capture.mcpComma"],
    ["claude-code", "an empty file", "", "nothing"],
    ["claude-code", "a blank file", " \n", "nothing"],
    ["claude-code", "broken JSON", BROKEN, "capture.mcpSyntax"],
    ["cursor-cli", "comments", COMMENTS, "mcpServers"],
    ["cursor-cli", "trailing commas", COMMA, "mcpServers"],
    ["cursor-cli", "a blank file", " \n", "nothing"],
    ["cursor-cli", "broken JSON, which it reads in part", BROKEN, "capture.mcpPartial"],
    ["gemini-cli", "comments", COMMENTS, "mcpServers"],
    ["gemini-cli", "trailing commas", COMMA, "capture.geminiComma"],
    ["gemini-cli", "an empty file", "", "capture.geminiEmpty"],
    ["gemini-cli", "a blank file", " \n", "capture.geminiEmpty"],
    ["gemini-cli", "broken JSON", BROKEN, "capture.geminiSyntax"],
    ["opencode", "comments", COMMENTS, "mcpServers"],
    ["opencode", "trailing commas", COMMA, "mcpServers"],
    ["opencode", "an empty file", "", "nothing"],
    ["opencode", "a blank file", " \n", "capture.mcpEmpty"],
    ["codex", "comments", `# mine\n${TOML}`, "mcp_servers"],
    ["codex", "trailing commas", '[mcp_servers.s]\ncommand = "x"\nargs = ["a",]\nenv = { K = "v", }\n', "mcp_servers"],
    ["codex", "a blank file", " \n", "nothing"],
    ["codex", "broken TOML", '[mcp_servers.s\ncommand = "x"\n', "capture.mcpSyntax"],
  ])("%s, %s", (harness, _, text, expected) => {
    expect(outcome(harness, text)).toBe(expected);
  });

  test("Gemini CLI says it won't start", () => {
    expect(() => parseMcpConfig("gemini-cli", COMMA, ".gemini/settings.json")).toThrow(
      "gemini-cli won't start: a comma ends a list or an object in .gemini/settings.json",
    );
  });

  test("the failure names the harness and the file", () => {
    expect(() => parseMcpConfig("claude-code", COMMENTS, ".mcp.json")).toThrow(
      "claude-code won't load .mcp.json: it holds comments, and claude-code reads plain JSON",
    );
  });
});

const root = mkdtempSync(join(tmpdir(), "ctxray-mcp-file-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let count = 0;
const contextOf = (files: Record<string, string>, home?: Record<string, string>): LaunchContext => {
  const run = join(root, `run-${++count}`);
  const dirs = { root: run, work: join(run, "work"), home: join(run, "home"), tmp: "", bin: "", logs: "" };
  const put = (base: string, all: Record<string, string>) => {
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(base, path)), { recursive: true });
      writeFileSync(join(base, path), text);
    }
  };
  mkdirSync(dirs.work, { recursive: true });
  put(dirs.work, files);
  if (home) put(join(run, "user"), home);
  const user = home && { home: join(run, "user"), env: {}, project: join(run, "repo") };
  const shim = async (name: string, command: readonly unknown[]) => ["ctxray", "__mcp-shim", name, "--", ...command];
  const remote = (name: string, url: string) => `http://127.0.0.1:1/m/${name}?to=${url}`;
  return { dirs, cwd: "", prompt: "", model: "m", provider: undefined, baseUrl: "", env: {}, shim, remote, user };
};

describe("launch", () => {
  test.each(["comments", "trailing commas"])(
    "Cursor CLI routes the servers of a .cursor/mcp.json with %s",
    async (kind) => {
      const context = contextOf({ ".cursor/mcp.json": kind === "comments" ? COMMENTS : COMMA });
      await launchCursorCli("agent", context);
      const routed = JSON.parse(readFileSync(join(context.dirs.work, ".cursor/mcp.json"), "utf8"));
      expect(routed.mcpServers.s.args).toEqual(["__mcp-shim", "s", "--", "x", kind === "comments" ? "a // b" : "a"]);
    },
  );

  test.each<
    [
      string,
      (context: LaunchContext) => Promise<unknown>,
      Record<string, string>,
      Record<string, string> | undefined,
      string,
      string,
    ]
  >([
    [
      "Claude Code, .mcp.json with comments",
      (c) => launchClaudeCode("claude", c),
      { ".mcp.json": COMMENTS },
      undefined,
      "capture.mcpComments",
      ".mcp.json",
    ],
    [
      "Claude Code, ~/.claude.json with a trailing comma",
      (c) => launchClaudeCode("claude", c),
      {},
      { ".claude.json": COMMA },
      "capture.mcpComma",
      "~/.claude.json",
    ],
    [
      "Cursor CLI, broken .cursor/mcp.json",
      (c) => launchCursorCli("agent", c),
      { ".cursor/mcp.json": BROKEN },
      undefined,
      "capture.mcpPartial",
      ".cursor/mcp.json",
    ],
    [
      "Gemini CLI, settings with a trailing comma",
      (c) => launchGeminiCli("gemini", c),
      { ".gemini/settings.json": COMMA },
      undefined,
      "capture.geminiComma",
      ".gemini/settings.json",
    ],
    [
      "Gemini CLI, empty user settings",
      (c) => launchGeminiCli("gemini", c),
      {},
      { ".gemini/settings.json": "" },
      "capture.geminiEmpty",
      "~/.gemini/settings.json",
    ],
    [
      "OpenCode, blank opencode.json",
      (c) => launchOpencode("opencode", c),
      { "opencode.json": " \n" },
      undefined,
      "capture.mcpEmpty",
      "opencode.json",
    ],
    [
      "Codex, broken config.toml",
      (c) => launchCodex("codex", c),
      { ".codex/config.toml": "[mcp_servers.s\n" },
      undefined,
      "capture.mcpSyntax",
      ".codex/config.toml",
    ],
  ])("%s stops the run", async (_, launch, files, home, key, file) => {
    await expect(launch(contextOf(files, home))).rejects.toMatchObject({ key, params: { file } });
  });

  test("Claude Code takes an empty .mcp.json as no servers and leaves it be", async () => {
    const context = contextOf({ ".mcp.json": "" });
    await launchClaudeCode("claude", context);
    expect(readFileSync(join(context.dirs.work, ".mcp.json"), "utf8")).toBe("");
  });
});
