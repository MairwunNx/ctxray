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
  const loadout = resolveCursor(inventory, { cwd: "", files: [] });
  return {
    paths: loadout.skills.listed.map((one) => `${one.path}${one.oneOf ? " *" : ""}`).sort(),
    tokens: loadout.tokens.byComponent.skills,
  };
};

// Cursor CLI 2026.12.10 takes the skills of one folder under `skills/` for one skill and lists the copy its walk
// of the disk meets first: `.claude` on APFS and tmpfs, `.agents` on ext4. Each copy shows, marked `*`.
test.each([
  [
    [".agents/skills/dup/SKILL.md", ".claude/skills/dup/SKILL.md"],
    [".agents/skills/dup/SKILL.md *", ".claude/skills/dup/SKILL.md *"],
  ],
  [
    [".codex/skills/dup/SKILL.md", ".cursor/skills/dup/SKILL.md", ".grok/skills/dup/SKILL.md"],
    [".codex/skills/dup/SKILL.md *", ".cursor/skills/dup/SKILL.md *", ".grok/skills/dup/SKILL.md *"],
  ],
  // One folder, two names: still one skill.
  [
    [".claude/skills/fold/SKILL.md one", ".cursor/skills/fold/SKILL.md two"],
    [".claude/skills/fold/SKILL.md *", ".cursor/skills/fold/SKILL.md *"],
  ],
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
  expect(listed(specs).paths).toEqual(expected);
});

// The copies of one folder reach the model once, the dearest of them counts.
test("copies of one folder count once", () => {
  const one = listed([".claude/skills/k/SKILL.md"]).tokens ?? 0;
  const copies = listed([".claude/skills/k/SKILL.md", ".agents/skills/k/SKILL.md"]).tokens ?? 0;
  expect(one).toBeGreaterThan(0);
  expect(copies).toBe(one);
});
