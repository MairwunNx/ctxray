import { expect, test } from "bun:test";
import type { Instruction, Inventory, Skill } from "../inventory.ts";
import { resolveGeminiCli } from "./resolve.ts";

// `path name`: a skill's file and the name its frontmatter gives.
const skill = (spec: string): Skill => {
  const [path = "", name = "dup"] = spec.split(" ");
  return { name, path, dir: "", description: `A skill from ${path}`, listed: true, body: "" };
};

// `path identity`: a context file and the file on disk it is.
const context = (spec: string): Instruction => {
  const [path = "", identity] = spec.split(" ");
  return { path, dir: "", kind: "memory", imports: [], text: path, ...(identity ? { identity } : {}) };
};

const resolve = (skills: string[], contexts: string[] = []) => {
  const inventory: Inventory = {
    harness: "gemini-cli",
    instructions: contexts.map(context),
    skills: skills.map(skill),
    commands: [],
    mcp: [],
    problems: [],
    contextFiles: { "": ["AGENTS.md", "CLAUDE.md"] },
  };
  return resolveGeminiCli(inventory, { cwd: "", files: [] });
};

// What Gemini CLI 0.73 listed on real runs: one skill per name, .agents/skills over .gemini/skills, and inside
// one folder the first by path.
test.each([
  [[".agents/skills/a/SKILL.md", ".gemini/skills/a/SKILL.md"], [".agents/skills/a/SKILL.md"]],
  [[".agents/skills/x-two/SKILL.md", ".agents/skills/x-one/SKILL.md"], [".agents/skills/x-one/SKILL.md"]],
  [[".gemini/skills/g-b/SKILL.md", ".gemini/skills/g-a/SKILL.md"], [".gemini/skills/g-a/SKILL.md"]],
  [
    [".gemini/skills/a/SKILL.md one", ".agents/skills/b/SKILL.md two"],
    [".agents/skills/b/SKILL.md", ".gemini/skills/a/SKILL.md"],
  ],
])("skills %p list %p", (specs, expected) => {
  expect(
    resolve(specs)
      .skills.listed.map((one) => one.path)
      .sort(),
  ).toEqual(expected);
});

// GEMINI.md and AGENTS.md as symlinks to CLAUDE.md load once, under the first of the names. Copies all load.
test.each([
  [["CLAUDE.md 1:1", "GEMINI.md 1:1", "AGENTS.md 1:1"], ["GEMINI.md"]],
  [["CLAUDE.md 1:1", "AGENTS.md 1:1"], ["AGENTS.md"]],
  [
    ["CLAUDE.md 1:1", "GEMINI.md 1:2", "AGENTS.md 1:1"],
    ["AGENTS.md", "GEMINI.md"],
  ],
  [
    ["CLAUDE.md", "GEMINI.md", "AGENTS.md"],
    ["AGENTS.md", "CLAUDE.md", "GEMINI.md"],
  ],
])("context files %p load as %p", (specs, expected) => {
  expect(resolve([], specs).rules.map((rule) => rule.path)).toEqual(expected);
});
