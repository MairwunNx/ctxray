import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import { CAPTURE_ADAPTERS } from "../adapters.ts";

// The names each build gives an MCP tool, quoted in the harness checks of stage 20.5.
test.each<[HarnessId, string, string, string]>([
  ["claude-code", "jira", "create_issue", "mcp__jira__create_issue"],
  ["claude-code", "my server", "get.issue", "mcp__my_server__get_issue"],
  ["codex", "jira", "create_issue", "mcp__jira__create_issue"],
  ["codex", "my-docs", "find-page", "mcp__my_docs__find_page"],
  ["codex", "my.docs", "get.page", "mcp__my_docs__get_page"],
  ["gemini-cli", "jira", "create_issue", "mcp_jira_create_issue"],
  ["gemini-cli", "a b", "x.y", "mcp_a_b_x.y"],
  ["gemini-cli", "mcp_docs", "find", "mcp_docs_find"],
  ["gemini-cli", "MCP_zz", "find", "mcp_MCP_zz_find"],
  ["gemini-cli", "mcp docs", "find", "mcp_mcp_docs_find"],
  ["gemini-cli", "s", "t".repeat(70), `mcp_s_${"t".repeat(24)}...${"t".repeat(30)}`],
  ["cursor-cli", "jira", "create_issue", "mcp_jira_create_issue"],
  ["opencode", "jira", "create_issue", "jira_create_issue"],
  ["opencode", "my.server", "tool", "my_server_tool"],
])("%s names %s/%s as %s", (harness, server, tool, expected) => {
  expect(CAPTURE_ADAPTERS[harness]?.mcpName(server, tool)).toBe(expected);
});

test("Cursor CLI cuts a long name to 57 characters and a hash", () => {
  const name = CAPTURE_ADAPTERS["cursor-cli"]?.mcpName("server", "t".repeat(80)) ?? "";
  expect(name).toHaveLength(64);
  expect(name.slice(0, 57)).toBe(`mcp_server_${"t".repeat(46)}`);
  expect(name.slice(57)).toMatch(/^[0-9a-f]{7}$/);
});
