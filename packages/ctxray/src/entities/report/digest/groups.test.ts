import { expect, test } from "bun:test";
import { START } from "../report.fixture.ts";
import { groupsOf, withMark } from "./groups.ts";
import { lostToolsOf, piecesOf } from "./pieces.ts";

const coverage = {
  harness: "claude-code" as const,
  kinds: [],
  untested: ["payments/.claude/skills/refunds/SKILL.md", "payments/.claude/rules/web.md"],
  dead: ["payments/.claude/rules/web.md"],
  noPrompts: [],
};

test("groups: what the reader changes first, the harness's own prompt and tools last", () => {
  const { groups } = groupsOf(piecesOf(START));
  expect(groups.map((group) => [group.component, group.tokens])).toEqual([
    ["rules", 120],
    ["skills", 30],
    ["mcp", 400],
    ["system", 900],
    ["tools", 500],
    ["messages", 50],
  ]);
});

test("an MCP tool the model never gets names the one it gets", () => {
  const start = {
    ...START,
    mcp: {
      servers: [{ name: "jira" }, { name: "my docs" }, { name: "my_docs" }],
      tools: [
        { server: "jira", name: "search", tokens: 400 },
        { server: "my docs", name: "find", shadowedBy: { server: "my_docs", tool: "find" }, tokens: 0 },
        { server: "my_docs", name: "find", tokens: 0 },
      ],
    },
  };
  const mcp = piecesOf(start).filter((piece) => piece.component === "mcp");
  expect(mcp.map((piece) => [piece.label, piece.lostTo])).toEqual([
    ["jira/search", undefined],
    ["my docs/find", "my_docs/find"],
    ["my_docs/find", undefined],
  ]);
  expect(lostToolsOf(start)).toEqual([{ tool: "my docs/find", by: "my_docs/find" }]);
});

test("coverage marks a piece by the end of its path, and keeps the files the loadout lacks apart", () => {
  const { groups, outside } = groupsOf(piecesOf(START), coverage);
  const skills = groups.find((group) => group.component === "skills");
  expect(skills?.rows.map((row) => [row.label, row.marks])).toEqual([["refunds", ["untested"]]]);
  expect(outside).toEqual([{ path: "payments/.claude/rules/web.md", marks: ["untested", "dead"] }]);
});

test.each([
  [undefined, 2],
  ["untested", 1],
  ["dead", 0],
] as const)("rows with mark %s: %d", (mark, count) => {
  const { groups } = groupsOf(piecesOf(START), coverage);
  const rows = groups
    .filter((group) => group.component === "rules" || group.component === "skills")
    .flatMap((group) => group.rows);
  expect(withMark(rows, mark).length).toBe(count);
});
