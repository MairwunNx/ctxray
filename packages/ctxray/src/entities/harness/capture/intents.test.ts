import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import type { Exchange, HarnessId } from "#shared/contract/index.ts";
import { CAPTURE_ADAPTERS } from "../adapters.ts";
import type { Intent } from "./model.ts";

// Absolute on every system: a harness gets the path the way its own system writes it.
const WORK = resolve("/work");
const w = (path: string) => join(WORK, path);
// A Codex request with classic tools: its shell tool is `exec_command`.
const REQUEST = { body: { tools: [] } } as unknown as Exchange;
const SKILL = { name: "refunds", path: ".claude/skills/refunds/SKILL.md" };

// The test's actions as each harness's own tool, as their builds name them (stage 20.5 checks).
test.each<[HarnessId, Intent, unknown]>([
  ["claude-code", { tool: "Read", input: { path: "a.kt" } }, { name: "Read", input: { file_path: `${w("a.kt")}` } }],
  ["claude-code", { tool: "Skill", input: SKILL }, { name: "Skill", input: { skill: "refunds" } }],
  ["claude-code", { tool: "Shell", input: { command: "ls" } }, { name: "Bash", input: { command: "ls" } }],
  [
    "claude-code",
    { tool: "Write", input: { path: "n.md", content: "x" } },
    { name: "Write", input: { file_path: `${w("n.md")}`, content: "x" } },
  ],
  ["codex", { tool: "Read", input: { path: "a.kt" } }, { name: "exec_command", input: { cmd: `cat '${w("a.kt")}'` } }],
  [
    "codex",
    { tool: "Skill", input: SKILL },
    { name: "exec_command", input: { cmd: `cat '${w(".claude/skills/refunds/SKILL.md")}'` } },
  ],
  ["codex", { tool: "Shell", input: { command: "ls" } }, { name: "exec_command", input: { cmd: "ls" } }],
  [
    "codex",
    { tool: "Write", input: { path: "n.md", content: "x" } },
    { name: "exec_command", input: { cmd: `cat > '${w("n.md")}' <<'CTXRAY_EOF'\nx\nCTXRAY_EOF` } },
  ],
  [
    "codex",
    { tool: "Write", input: { path: "n.md", content: "x\r\n" } },
    { name: "exec_command", input: { cmd: `cat > '${w("n.md")}' <<'CTXRAY_EOF'\nx\r\nCTXRAY_EOF` } },
  ],
  [
    "codex",
    { tool: "mcp__jira__search_issues", input: {} },
    { name: "search_issues", namespace: "mcp__jira", input: {} },
  ],
  [
    "gemini-cli",
    { tool: "Read", input: { path: "a.kt" } },
    { name: "read_file", input: { file_path: `${w("a.kt")}` } },
  ],
  ["gemini-cli", { tool: "Skill", input: SKILL }, { name: "activate_skill", input: { name: "refunds" } }],
  ["gemini-cli", { tool: "Shell", input: { command: "ls" } }, { name: "run_shell_command", input: { command: "ls" } }],
  [
    "gemini-cli",
    { tool: "Write", input: { path: "n.md", content: "x" } },
    { name: "write_file", input: { file_path: `${w("n.md")}`, content: "x" } },
  ],
  ["opencode", { tool: "Read", input: { path: "a.kt" } }, { name: "read", input: { filePath: `${w("a.kt")}` } }],
  ["opencode", { tool: "Skill", input: SKILL }, { name: "skill", input: { name: "refunds" } }],
  [
    "opencode",
    { tool: "Shell", input: { command: "ls" } },
    { name: "bash", input: { command: "ls", description: "ls" } },
  ],
  [
    "opencode",
    { tool: "Write", input: { path: "n.md", content: "x" } },
    { name: "write", input: { filePath: `${w("n.md")}`, content: "x" } },
  ],
  ["cursor-cli", { tool: "Read", input: { path: "a.kt" } }, { name: "Read", input: { path: `${w("a.kt")}` } }],
  [
    "cursor-cli",
    { tool: "Skill", input: SKILL },
    { name: "Read", input: { path: `${w(".claude/skills/refunds/SKILL.md")}` } },
  ],
  ["cursor-cli", { tool: "Shell", input: { command: "ls" } }, { name: "Shell", input: { command: "ls" } }],
  [
    "cursor-cli",
    { tool: "Write", input: { path: "n.md", content: "x" } },
    { name: "Write", input: { path: `${w("n.md")}`, contents: "x" } },
  ],
])("%s: %o", (harness, intent, expected) => {
  expect(CAPTURE_ADAPTERS[harness]?.call(intent, WORK, REQUEST)).toEqual(expected as never);
});

test("Cursor CLI reaches an MCP tool through CallMcpTool and reads such a call back", () => {
  const cursor = CAPTURE_ADAPTERS["cursor-cli"];
  const intent = cursor?.mcpCall?.("jira", "search_issues", { jql: "x" });
  expect(intent).toEqual({
    tool: "CallMcpTool",
    input: { server: "jira", toolName: "search_issues", arguments: { jql: "x" } },
  });
  expect(cursor?.mcpOf?.({ name: "CallMcpTool", input: intent?.input })).toEqual({
    server: "jira",
    tool: "search_issues",
  });
  expect(cursor?.mcpOf?.({ name: "Read", input: {} })).toBeUndefined();
});
