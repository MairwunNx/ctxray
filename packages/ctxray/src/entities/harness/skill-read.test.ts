import { expect, test } from "bun:test";
import type { Exchange, Json } from "#shared/contract/index.ts";
import type { Segment } from "./capture/model.ts";
import { segmentClaudeCode } from "./claude-code/segment.ts";
import { segmentCodex } from "./codex/segment.ts";
import { segmentCursorCli } from "./cursor/segment.ts";
import { segmentGeminiCli } from "./gemini-cli/segment.ts";
import { segmentOpencode } from "./opencode/segment.ts";

const WORK = "/run/work";
const SKILL =
  "---\nname: refunds\ndescription: Refunds\n---\nCall refund().\n\n⟦ctx:.claude/skills/refunds/SKILL.md⟧\n";
// A read tool's lines, numbered the way each harness numbers them.
const numbered = (separator: string) =>
  SKILL.split("\n")
    .map((line, index) => `${index + 1}${separator}${line}`)
    .join("\n");

const exchange = (protocol: string, body: Json) => ({ protocol, body }) as unknown as Exchange;

// One tool call and its result, in each harness's wire.
const anthropic = (name: string, input: Json, output: string): Json => ({
  messages: [
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name, input }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: output }] },
  ],
});
const chat = (name: string, input: Json, output: string): Json => ({
  messages: [
    {
      role: "assistant",
      content: "",
      tool_calls: [{ id: "t1", type: "function", function: { name, arguments: JSON.stringify(input) } }],
    },
    { role: "tool", tool_call_id: "t1", content: output },
  ],
});
const gemini = (name: string, args: Json, output: string): Json => ({
  contents: [
    { role: "model", parts: [{ functionCall: { id: "t1", name, args } }] },
    { role: "user", parts: [{ functionResponse: { id: "t1", name, response: { output } } }] },
  ],
});
const responses = (name: string, input: Json, output: string): Json => ({
  input: [
    { type: "function_call", name, call_id: "t1", arguments: JSON.stringify(input) },
    { type: "function_call_output", call_id: "t1", output },
  ],
});

type Segmenter = (request: Exchange, work: string) => Segment[];
const HARNESSES: Record<string, [Segmenter, string, typeof anthropic]> = {
  "claude-code": [segmentClaudeCode, "anthropic", anthropic],
  codex: [segmentCodex, "responses", responses],
  "cursor-cli": [segmentCursorCli, "chat", chat],
  "gemini-cli": [segmentGeminiCli, "gemini", gemini],
  opencode: [segmentOpencode, "chat", chat],
  "opencode (anthropic)": [segmentOpencode, "anthropic", anthropic],
};

const loaded = (harness: string, tool: string, input: Json, output: string) => {
  const [segment, protocol, wire] = HARNESSES[harness] as [Segmenter, string, typeof anthropic];
  return segment(exchange(protocol, wire(tool, input, output)), WORK)
    .filter((one) => one.component === "skills")
    .map((one) => one.id);
};

const PATH = `${WORK}/.claude/skills/refunds/SKILL.md`;
const YES = ["loaded:.claude/skills/refunds"];

// A model that reads SKILL.md like any file, past the skill tool, loads the skill all the same (BUGS 2, 6).
test.each<[string, string, Json, string, string[]]>([
  ["claude-code", "Read", { file_path: PATH }, numbered("\t"), YES],
  ["claude-code", "Read", { file_path: PATH }, numbered("→"), YES],
  ["claude-code", "Bash", { command: "cat .claude/skills/refunds/SKILL.md" }, SKILL, YES],
  ["claude-code", "Bash", { command: "cd .claude/skills/refunds && cat SKILL.md" }, SKILL, YES],
  ["claude-code", "Bash", { command: "head -5 .claude/skills/refunds/SKILL.md" }, "---\nname: refunds\n", YES],
  ["claude-code", "Read", { file_path: PATH }, "File does not exist.", []],
  [
    "claude-code",
    "Bash",
    { command: "grep -rn refund .claude" },
    `${PATH}:7:⟦ctx:.claude/skills/refunds/SKILL.md⟧`,
    [],
  ],
  ["claude-code", "Read", { file_path: `${WORK}/src/refunds.ts` }, "1\tname: x", []],
  ["codex", "exec_command", { cmd: "cat .claude/skills/refunds/SKILL.md" }, SKILL, YES],
  ["cursor-cli", "Read", { path: PATH }, numbered("|"), YES],
  ["cursor-cli", "Shell", { command: "cat .claude/skills/refunds/SKILL.md" }, SKILL, YES],
  ["gemini-cli", "read_file", { file_path: PATH }, SKILL, YES],
  ["gemini-cli", "run_shell_command", { command: "cat .claude/skills/refunds/SKILL.md" }, `Output: ${SKILL}`, YES],
  ["gemini-cli", "read_file", { file_path: PATH }, "Error: file not found", []],
  ["opencode", "read", { filePath: PATH }, `<content>\n${numbered(": ")}\n</content>`, YES],
  ["opencode", "bash", { command: "cat .claude/skills/refunds/SKILL.md" }, SKILL, YES],
  ["opencode (anthropic)", "read", { filePath: PATH }, `<content>\n${numbered(": ")}\n</content>`, YES],
  ["opencode", "read", { filePath: PATH }, "Error: File not found", []],
])("%s %s %j", (harness, tool, input, output, expected) => {
  expect(loaded(harness, tool, input, output)).toEqual(expected);
});
