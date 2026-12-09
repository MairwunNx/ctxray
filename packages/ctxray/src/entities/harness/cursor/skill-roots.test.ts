import { expect, test } from "bun:test";
import type { Inventory, Skill } from "../inventory.ts";
import { resolveCursor } from "./resolve.ts";

// `path name`: a skill's file and the name its frontmatter gives.
const skill = (spec: string): Skill => {
  const [path = "", name = "dup"] = spec.split(" ");
  return { name, path, dir: "", description: `A skill from ${path}`, listed: true, body: "" };
};

const listed = (specs: string[]) => {
  const inventory: Inventory = {
    harness: "cursor-cli",
    instructions: [],
    skills: specs.map(skill),
    commands: [],
    mcp: [],
    problems: [],
  };
  return resolveCursor(inventory, { cwd: "", files: [] })
    .skills.listed.map((one) => one.path)
    .sort();
};

// What Cursor CLI 2026.12.04 listed on real runs: one skill per folder under `skills/`, by this order of roots.
test.each([
  [[".agents/skills/dup/SKILL.md", ".claude/skills/dup/SKILL.md"], [".claude/skills/dup/SKILL.md"]],
  [[".agents/skills/dup/SKILL.md", ".codex/skills/dup/SKILL.md"], [".codex/skills/dup/SKILL.md"]],
  [[".codex/skills/dup/SKILL.md", ".claude/skills/dup/SKILL.md"], [".claude/skills/dup/SKILL.md"]],
  [[".agents/skills/dup/SKILL.md", ".grok/skills/dup/SKILL.md"], [".grok/skills/dup/SKILL.md"]],
  [[".grok/skills/dup/SKILL.md", ".codex/skills/dup/SKILL.md"], [".codex/skills/dup/SKILL.md"]],
  [[".claude/skills/dup/SKILL.md", ".cursor/skills/dup/SKILL.md"], [".cursor/skills/dup/SKILL.md"]],
  // One folder, two names: still one skill.
  [[".claude/skills/fold/SKILL.md one", ".cursor/skills/fold/SKILL.md two"], [".cursor/skills/fold/SKILL.md"]],
  // One name, two folders: two skills.
  [
    [".claude/skills/a/SKILL.md same", ".cursor/skills/b/SKILL.md same"],
    [".claude/skills/a/SKILL.md", ".cursor/skills/b/SKILL.md"],
  ],
  // A nested folder is a folder of its own.
  [
    [".agents/skills/sub/q/SKILL.md q", ".claude/skills/q/SKILL.md q"],
    [".agents/skills/sub/q/SKILL.md", ".claude/skills/q/SKILL.md"],
  ],
])("%p lists %p", (specs, expected) => {
  expect(listed(specs)).toEqual(expected);
});
