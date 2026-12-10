import { expect, test } from "bun:test";
import { type McpHarness, mcpMergeProblems, mcpUnderscoreProblems } from "./mcp-names.ts";

const SECTION: Record<McpHarness, string> = {
  "claude-code": "mcpServers",
  "gemini-cli": "mcpServers",
  opencode: "mcp",
};
const fileOf = (harness: McpHarness, names: readonly string[]) => {
  const servers = Object.fromEntries(names.map((name) => [name, { command: "bun" }]));
  return {
    path: "config.json",
    text: JSON.stringify({ [SECTION[harness]]: servers }, null, 2),
    section: SECTION[harness],
  };
};
const merged = (harness: McpHarness, names: readonly string[], disabled: readonly string[] = []) =>
  mcpMergeProblems(
    harness,
    harness,
    names.map((name) => ({ name, path: "config.json", enabled: !disabled.includes(name) })),
    fileOf(harness, names),
  ).map(({ line, params }) => [line, params["name"], params["other"], params["wire"]]);

// Pairs each harness gave the model under one prefix in a run (Claude Code 2.1.337, Gemini CLI 0.72.1, OpenCode 1.19.6).
test.each<[McpHarness, string, string, string]>([
  ["claude-code", "my.docs", "my_docs", "mcp__my_docs__"],
  ["claude-code", "x.y", "x_y", "mcp__x_y__"],
  ["claude-code", "dök", "d_k", "mcp__d_k__"],
  ["claude-code", "my docs", "my_docs", "mcp__my_docs__"],
  ["opencode", "my.docs", "my_docs", "my_docs_"],
  ["opencode", "dök", "d_k", "d_k_"],
  ["gemini-cli", "my docs", "my_docs", "mcp_my_docs_"],
  ["gemini-cli", "my@docs", "my_docs", "mcp_my_docs_"],
  ["gemini-cli", "docs", "mcp_docs", "mcp_docs_"],
  ["gemini-cli", "dök", "d_k", "mcp_d_k_"],
])("%s gives %p and %p one prefix", (harness, first, second, wire) => {
  expect(merged(harness, [first, "jira", second])).toEqual([
    [3, first, second, wire],
    [9, second, first, wire],
  ]);
});

// Pairs that stayed apart in the same runs.
test.each<[McpHarness, string, string]>([
  ["claude-code", "my-docs", "my_docs"],
  ["claude-code", "My_Docs", "my_docs"],
  ["claude-code", "docs", "mcp_docs"],
  ["opencode", "my-docs", "my_docs"],
  ["opencode", "My_Docs", "my_docs"],
  ["gemini-cli", "my-docs", "my_docs"],
  ["gemini-cli", "my.docs", "my_docs"],
  ["gemini-cli", "My_Docs", "my_docs"],
  ["gemini-cli", "mcp docs", "docs"],
  ["gemini-cli", "MCP_zz", "zz"],
])("%s keeps %p and %p apart", (harness, first, second) => {
  expect(merged(harness, [first, second])).toEqual([]);
});

test.each<McpHarness>(["claude-code", "gemini-cli", "opencode"])(
  "%s: a server switched off meets nobody",
  (harness) => {
    expect(merged(harness, ["my docs", "my_docs"], ["my docs"])).toEqual([]);
  },
);

test("a key with the same name outside the servers' section is not their line", () => {
  const text = '{\n  "command": { "my.docs": {} },\n  "mcp": {\n    "my.docs": {},\n    "my_docs": {}\n  }\n}';
  const servers = ["my.docs", "my_docs"].map((name) => ({ name, path: "opencode.json", enabled: true }));
  const found = mcpMergeProblems("opencode", "OpenCode", servers, { path: "opencode.json", text, section: "mcp" });
  expect(found.map(({ line }) => line)).toEqual([4, 5]);
});

// Claude Code 2.1.337: `--allowedTools mcp__a__b` left a__b's tools denied, a deny for `mcp__a` removed them,
// and `a..b` and `e_` broke the same way. `_d` and `ab` worked.
test.each<[string, string | undefined, string | undefined]>([
  ["a__b", "mcp__a__b", "mcp__a"],
  ["a..b", "mcp__a__b", "mcp__a"],
  ["e_", "mcp__e_", "mcp__e"],
  ["my docs__x", "mcp__my_docs__x", "mcp__my_docs"],
  ["_d", undefined, undefined],
  ["ab", undefined, undefined],
  ["a_b", undefined, undefined],
  ["my-docs", undefined, undefined],
])("Claude Code reads %p in a permission rule as %p", (name, wire, head) => {
  const found = mcpUnderscoreProblems([{ name, path: ".mcp.json", enabled: true }], fileOf("claude-code", [name]));
  expect(found.map(({ line, params }) => [line, params["wire"], params["head"]])).toEqual(
    wire === undefined ? [] : [[3, wire, head]],
  );
});

test("a server switched off has no permission rules to break", () => {
  expect(
    mcpUnderscoreProblems([{ name: "a__b", path: ".mcp.json", enabled: false }], fileOf("claude-code", ["a__b"])),
  ).toEqual([]);
});
