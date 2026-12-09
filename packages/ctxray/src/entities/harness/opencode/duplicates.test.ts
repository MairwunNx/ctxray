import { expect, test } from "bun:test";
import type { Inventory, Skill } from "../inventory.ts";
import { resolveOpencode } from "./resolve.ts";

// `path text`: a skill named `dup` and the text of its listing line.
const skill = (spec: string): Skill => {
  const [path = "", description = "short"] = spec.split(" ");
  const dir = path.includes("/.") ? path.slice(0, path.indexOf("/.")) : "";
  return { name: "dup", path, dir, description, listed: true, body: "" };
};

const resolve = (cwd: string, specs: string[]) => {
  const inventory: Inventory = {
    harness: "opencode",
    instructions: [],
    skills: specs.map(skill),
    commands: [],
    mcp: [],
    problems: [],
  };
  return resolveOpencode(inventory, { cwd, files: [] });
};

// OpenCode 1.19.6 took `.agents`, `.claude`, or `sub`'s copy by chance on real runs: every copy on the way
// from the cwd to the root shows, marked `oneOf`, and one alone stays plain.
test.each([
  ["", [".claude/skills/dup/SKILL.md", ".agents/skills/dup/SKILL.md"], [true, true]],
  ["sub", [".agents/skills/dup/SKILL.md", "sub/.claude/skills/dup/SKILL.md"], [true, true]],
  ["", [".agents/skills/dup/SKILL.md", "sub/.claude/skills/dup/SKILL.md"], [undefined]],
  ["", [".opencode/skills/dup/SKILL.md"], [undefined]],
])("with cwd %p, %p list as one of them: %p", (cwd, specs, oneOf) => {
  expect(resolve(cwd, specs).skills.listed.map((one) => one.oneOf)).toEqual(oneOf);
});

test("copies of one skill cost the tokens of the dearest once", () => {
  const two = resolve("", [".claude/skills/dup/SKILL.md short", ".agents/skills/dup/SKILL.md much-longer-text-here"]);
  const one = resolve("", [".agents/skills/dup/SKILL.md much-longer-text-here"]);
  expect(two.tokens.byComponent.skills).toBe(one.tokens.byComponent.skills);
});
