import { expect, test } from "bun:test";
import { bytesOf, type Case, checkCases, p, ZWSP } from "./fix.fixture.ts";
import { planFixes } from "./plan.ts";

// Fixes that move files, import one from another, or set the execute bit.
const CASES: Case[] = [
  [
    ".cursorrules with a rule in its place",
    { ".cursorrules": "x\n", ".cursor/rules/CursorRules.mdc": "y\n" },
    p("lint.legacyCursorrules", ".cursorrules"),
    "fix.taken",
  ],
  [
    ".cursorrules with frontmatter",
    { ".cursorrules": "---\nx: 1\n---\n" },
    p("lint.legacyCursorrules", ".cursorrules"),
    "fix.legacyFrontmatter",
  ],
  [
    "claude.md takes its case",
    { "app/claude.md": "x\n" },
    p("lint.letterCase", "app/claude.md", { expected: "app/CLAUDE.md" }),
    { "app/claude.md": undefined, "app/CLAUDE.md": "x\n" },
  ],
  [
    ".Claude moves as a folder",
    { ".Claude/settings.json": "{}", ".Claude/rules/a.md": "x\n" },
    p("lint.letterCase", ".Claude/rules/a.md", { expected: ".claude/rules/a.md" }),
    { ".claude/settings.json": "{}", ".claude/rules/a.md": "x\n" },
  ],
  [
    "AGENT.md becomes AGENTS.md",
    { "AGENT.md": "x\n" },
    p("lint.misnamed", "AGENT.md", { expected: "AGENTS.md" }),
    { "AGENT.md": undefined, "AGENTS.md": "x\n" },
  ],
  [
    "AGENT.md beside an AGENTS.md",
    { "AGENT.md": "x\n", "agents.md": "y\n" },
    p("lint.misnamed", "AGENT.md", { expected: "AGENTS.md" }),
    "fix.taken",
  ],
  [
    "a lone skill file becomes a folder",
    { ".claude/skills/x.md": "x\n" },
    p("lint.misnamed", ".claude/skills/x.md", { expected: ".claude/skills/x/SKILL.md" }),
    { ".claude/skills/x/SKILL.md": "x\n" },
  ],
  [
    "CLAUDE.md imports its AGENTS.md",
    { "app/CLAUDE.md": "# A\r\n\r\nB\r\n", "app/AGENTS.md": "# A\n\nB\n" },
    p("lint.duplicateText", "app/CLAUDE.md", { other: "app/AGENTS.md" }),
    { "app/CLAUDE.md": "@AGENTS.md\r\n", "app/AGENTS.md": "# A\n\nB\n" },
  ],
  [
    "AGENTS.md reported, CLAUDE.md fixed",
    { "AGENTS.md": "x\n", "CLAUDE.md": "x\n" },
    p("lint.duplicateText", "AGENTS.md", { other: "CLAUDE.md" }),
    { "CLAUDE.md": "@AGENTS.md\n" },
  ],
  [
    "two AGENTS.md in different folders",
    { "AGENTS.md": "x\n", "app/AGENTS.md": "x\n" },
    p("lint.duplicateText", "app/AGENTS.md", { other: "AGENTS.md" }),
    "fix.duplicatePair",
  ],
  [
    "a missing hook script",
    {},
    p("lint.hookMissing", ".claude/settings.json", { script: "x.sh" }),
    "fix.missingScript",
  ],
  ["a missing MCP program", {}, p("lint.mcpMissing", ".mcp.json", { name: "x", script: "bin/x" }), "fix.missingScript"],
];

checkCases(CASES);

test("the execute bit is the whole fix of a script without it", () => {
  const plan = planFixes(
    [p("lint.hookNotExecutable", ".claude/settings.json", { script: "scripts/fmt.sh" }, 3)],
    [],
    new Map(),
  );
  expect(plan.edits).toEqual([{ kind: "chmod", path: "scripts/fmt.sh", origin: expect.any(String) }]);
});

test("one finding from several harnesses gets one fix", () => {
  const files = { "CLAUDE.md": `a${ZWSP}\n` };
  const finding = (harness: string) => p("lint.hiddenText", "CLAUDE.md", { harness }, 1);
  const plan = planFixes([finding("Claude Code"), finding("Cursor CLI")], ["CLAUDE.md"], bytesOf(files));
  expect(plan.edits).toHaveLength(1);
});
