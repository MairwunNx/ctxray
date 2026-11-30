import { expect, test } from "bun:test";
import type { Exchange } from "#shared/contract/index.ts";
import { segmentCursorCli } from "./segment.ts";

const WORK = "/work";
const exchange = (path: string, result: string) =>
  ({
    protocol: "chat",
    body: {
      messages: [
        {
          role: "assistant",
          content: "",
          tool_calls: [{ id: "c1", type: "function", function: { name: "Read", arguments: JSON.stringify({ path }) } }],
        },
        { role: "tool", tool_call_id: "c1", content: result },
      ],
    },
  }) as unknown as Exchange;

const loaded = (path: string, result: string) =>
  segmentCursorCli(exchange(path, result), WORK)
    .filter((segment) => segment.component === "skills")
    .map((segment) => segment.id);

// Cursor CLI has no skill tool: a read of SKILL.md is the skill's body in the context (BUGS 2).
test.each<[string, string, string, string[]]>([
  [
    "a SKILL.md read",
    "/work/.claude/skills/refunds/SKILL.md",
    "---\nname: refunds\n---\nRefund orders.",
    ["loaded:.claude/skills/refunds"],
  ],
  [
    "with line numbers",
    "/work/.claude/skills/refunds/SKILL.md",
    "     1|---\n     2|name: refunds\n",
    ["loaded:.claude/skills/refunds"],
  ],
  ["a read that failed", "/work/.claude/skills/refunds/SKILL.md", "File not found", []],
  ["another file", "/work/app/a.kt", "name: x", []],
])("%s", (_, path, result, expected) => {
  expect(loaded(path, result)).toEqual(expected);
});
