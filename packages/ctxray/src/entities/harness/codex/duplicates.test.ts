import { expect, test } from "bun:test";
import type { Inventory, Skill } from "../inventory.ts";
import { resolveCodex } from "./resolve.ts";

// `path real`: a skill's path and the SKILL.md behind it.
const skill = (spec: string): Skill => {
  const [path = "", identity = path] = spec.split(" ");
  return { name: "dup", path, dir: "", description: `A skill from ${path}`, listed: true, body: "", identity };
};

// What Codex 0.175 listed on real runs: a file once, under .codex/skills when it has a path there. Copies and
// skills that share a name stay.
test.each([
  [[".agents/skills/f/SKILL.md .codex/skills/f/SKILL.md", ".codex/skills/f/SKILL.md"], [".codex/skills/f/SKILL.md"]],
  [[".agents/skills/z/SKILL.md", ".codex/skills/a/SKILL.md .agents/skills/z/SKILL.md"], [".codex/skills/a/SKILL.md"]],
  [
    [".agents/skills/k/SKILL.md", ".codex/skills/k/SKILL.md"],
    [".agents/skills/k/SKILL.md", ".codex/skills/k/SKILL.md"],
  ],
])("skills %p list %p", (specs, expected) => {
  const inventory: Inventory = {
    harness: "codex",
    instructions: [],
    skills: specs.map(skill),
    commands: [],
    mcp: [],
    problems: [],
  };
  const listed = resolveCodex(inventory, { cwd: "", files: [] }).skills.listed.map((one) => one.path);
  expect(listed.sort()).toEqual(expected);
});
