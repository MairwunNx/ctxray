import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Inventory, Skill } from "../inventory.ts";
import { openProject } from "../project.ts";
import { discoverClaudeCode } from "./discover.ts";
import { resolveClaudeCode } from "./resolve.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const skill = (path: string): Skill => {
  const dir = path.includes("/.claude/") ? path.slice(0, path.indexOf("/.claude/")) : "";
  const name = path.split("/").at(-2) ?? "";
  return { name, path, dir, description: `A skill from ${path}`, listed: true, body: "" };
};

// What Claude Code 2.1.332 listed on real runs: the folder nearer the cwd wins a name, other names stay.
test.each([
  ["", [".claude/skills/x/SKILL.md", "sub/.claude/skills/x/SKILL.md"], [".claude/skills/x/SKILL.md"]],
  ["sub", [".claude/skills/x/SKILL.md", "sub/.claude/skills/x/SKILL.md"], ["sub/.claude/skills/x/SKILL.md"]],
  [
    "sub",
    [".claude/skills/a/SKILL.md", "sub/.claude/skills/b/SKILL.md"],
    [".claude/skills/a/SKILL.md", "sub/.claude/skills/b/SKILL.md"],
  ],
])("with cwd %p, skills %p list %p", (cwd, paths, expected) => {
  const inventory: Inventory = {
    harness: "claude-code",
    instructions: [],
    skills: paths.map(skill),
    commands: [],
    mcp: [],
    problems: [],
  };
  const listed = resolveClaudeCode(inventory, { cwd, files: [] }).skills.listed.map((one) => one.path);
  expect(listed.sort()).toEqual(expected);
});

// A symlinked rule loads once under the real file's name, a symlinked command once under its first name.
// Copies with the same text stay two.
test.each([
  [{ ".claude/rules/a.md": "A\n" }, { ".claude/rules/b.md": "a.md" }, [".claude/rules/a.md"], []],
  [{ ".claude/rules/z.md": "Z\n" }, { ".claude/rules/a.md": "z.md" }, [".claude/rules/z.md"], []],
  [{ ".claude/rules/a.md": "A\n", ".claude/rules/b.md": "A\n" }, {}, [".claude/rules/a.md", ".claude/rules/b.md"], []],
  [{ ".claude/commands/z.md": "Z\n" }, { ".claude/commands/a.md": "z.md" }, [], ["a"]],
  [{ ".claude/commands/x.md": "X\n" }, { ".claude/commands/y.md": "x.md" }, [], ["x"]],
])("files %p with links %p load rules %p and commands %p", async (files, links, rules, commands) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-claude-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  for (const [path, target] of Object.entries(links)) symlinkSync(target, join(root, path));
  const inventory = await discoverClaudeCode(await openProject(root));
  expect(inventory.instructions.map((file) => file.path).sort()).toEqual(rules);
  expect(inventory.commands.map((command) => command.name)).toEqual(commands);
});
