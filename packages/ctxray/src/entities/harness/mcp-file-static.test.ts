import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "./adapters.ts";
import { ruleOf } from "./layers/lint-config.ts";
import { openProject } from "./project.ts";

// L1–L3 read an MCP config with the function capture reads it with (mcp-file.ts): the servers the harness of the
// lock loads, or the reason it won't load the file (TASK-40).
const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const discovered = async (harness: HarnessId, path: string, text: string) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-mcp-static-"));
  roots.push(root);
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  const inventory = await STATIC_ADAPTERS[harness]?.discover(await openProject(root));
  if (!inventory) throw new Error(harness);
  const found = inventory.problems.filter((problem) => ruleOf(problem.key) === "bad-json");
  return (
    found.map((problem) => `${problem.key} ${problem.path}`).join(",") || inventory.mcp.map((one) => one.name).join(",")
  );
};

const SERVERS = '{ "mcpServers": { "s": { "command": "x" } } }';
const COMMENTS = '{\n  // mine\n  "mcpServers": {\n    /* off */ "s": { "command": "x", "args": ["a // b"] }\n  }\n}';
const COMMA = '{\n  "mcpServers": {\n    "s": { "command": "x", "args": ["a",], },\n  },\n}';
const OPENCODE = (rest: string) => `{\n  // mine\n  "mcp": { "s": { "type": "local", "command": ["x"] }${rest} }\n}`;

test.each<[HarnessId, string, string, string, string]>([
  ["cursor-cli", ".cursor/mcp.json", "plain JSON", SERVERS, "s"],
  ["cursor-cli", ".cursor/mcp.json", "comments", COMMENTS, "s"],
  ["cursor-cli", ".cursor/mcp.json", "trailing commas", COMMA, "s"],
  ["cursor-cli", ".cursor/mcp.json", "a blank file", " \n", ""],
  ["cursor-cli", ".cursor/mcp.json", "broken JSON", '{ "mcpServers": {', "capture.mcpPartial .cursor/mcp.json"],
  ["claude-code", ".mcp.json", "plain JSON", SERVERS, "s"],
  ["claude-code", ".mcp.json", "an empty file", "", ""],
  ["claude-code", ".mcp.json", "a blank file", " \n", ""],
  ["claude-code", ".mcp.json", "comments", COMMENTS, "capture.mcpComments .mcp.json"],
  ["claude-code", ".mcp.json", "trailing commas", COMMA, "capture.mcpComma .mcp.json"],
  ["opencode", "opencode.json", "comments and a trailing comma", OPENCODE(","), "s"],
  ["opencode", "opencode.json", "an empty file", "", ""],
  ["opencode", "opencode.json", "a blank file", " \n", "capture.mcpEmpty opencode.json"],
  ["gemini-cli", ".gemini/settings.json", "comments", COMMENTS, "s"],
  ["gemini-cli", ".gemini/settings.json", "trailing commas", COMMA, "capture.geminiComma .gemini/settings.json"],
  [
    "gemini-cli",
    "sub/.gemini/settings.json",
    "a comma in a folder's settings",
    COMMA,
    "capture.geminiComma sub/.gemini/settings.json",
  ],
  ["gemini-cli", ".gemini/settings.json", "an empty file", "", "capture.geminiEmpty .gemini/settings.json"],
  ["gemini-cli", ".gemini/settings.json", "a blank file", " \n", "capture.geminiEmpty .gemini/settings.json"],
  [
    "gemini-cli",
    ".gemini/settings.json",
    "broken JSON",
    '{ "mcpServers": {',
    "capture.geminiSyntax .gemini/settings.json",
  ],
])("%s, %s with %s", async (harness, path, _, text, expected) => {
  expect(await discovered(harness, path, text)).toBe(expected);
});
