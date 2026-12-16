import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import { clashesOf, type Entry } from "./skill-clash.ts";

// `path name`: a skill with a text of its own, named `dup` unless the spec says otherwise.
const entry = (spec: string): Entry => {
  const [path = "", name = "dup"] = spec.split(" ");
  const dir = /^(.*)\/\.[^/]+\/skills\//.exec(path)?.[1] ?? "";
  return { name, path, dir, real: path, text: path };
};

// What each harness did with the pair on real runs, as the finding words it: one hides the other, both show, or
// chance picks one. `path > other` reads “the finding sits on path and names other”.
test.each<[HarnessId, string[], string[]]>([
  [
    "claude-code",
    [".claude/skills/dup/SKILL.md", "sub/.claude/skills/dup/SKILL.md"],
    ["hidden in sub .claude/skills/dup/SKILL.md > sub/.claude/skills/dup/SKILL.md"],
  ],
  ["claude-code", ["a/.claude/skills/dup/SKILL.md", "b/.claude/skills/dup/SKILL.md"], []],
  [
    "gemini-cli",
    [".gemini/skills/dup/SKILL.md", ".agents/skills/dup/SKILL.md"],
    ["hidden .gemini/skills/dup/SKILL.md > .agents/skills/dup/SKILL.md"],
  ],
  [
    "gemini-cli",
    [".agents/skills/x-two/SKILL.md", ".agents/skills/x-one/SKILL.md"],
    ["hidden .agents/skills/x-two/SKILL.md > .agents/skills/x-one/SKILL.md"],
  ],
  [
    "cursor-cli",
    [".claude/skills/k/SKILL.md one", ".cursor/skills/k/SKILL.md two"],
    ["random folder .cursor/skills/k/SKILL.md > .claude/skills/k/SKILL.md"],
  ],
  [
    "cursor-cli",
    [".claude/skills/a/SKILL.md", ".cursor/skills/b/SKILL.md"],
    ["twice .cursor/skills/b/SKILL.md > .claude/skills/a/SKILL.md"],
  ],
  [
    "codex",
    [".agents/skills/dup/SKILL.md", ".codex/skills/dup/SKILL.md"],
    ["twice .codex/skills/dup/SKILL.md > .agents/skills/dup/SKILL.md"],
  ],
  [
    "opencode",
    [".claude/skills/dup/SKILL.md", "sub/.agents/skills/dup/SKILL.md"],
    ["random sub/.agents/skills/dup/SKILL.md > .claude/skills/dup/SKILL.md"],
  ],
])("%s: %p", (harness, specs, expected) => {
  const words = {
    "lint.duplicateSkillHidden": "hidden",
    "lint.duplicateSkillHiddenIn": "hidden in",
    "lint.duplicateSkillTwice": "twice",
    "lint.duplicateSkillRandom": "random",
    "lint.duplicateSkillFolderRandom": "random folder",
  } as Record<string, string>;
  const found = clashesOf(harness, specs.map(entry)).map(
    ({ key, path, other, dir }) => `${[words[key], dir].filter(Boolean).join(" ")} ${path} > ${other}`,
  );
  expect(found).toEqual(expected);
});

test("a copy with the same text and a symlink stay quiet", () => {
  const same = [
    entry(".agents/skills/dup/SKILL.md"),
    { ...entry(".codex/skills/dup/SKILL.md"), text: ".agents/skills/dup/SKILL.md" },
  ];
  const linked = [
    entry(".agents/skills/dup/SKILL.md"),
    { ...entry(".codex/skills/dup/SKILL.md"), real: ".agents/skills/dup/SKILL.md" },
  ];
  expect([...clashesOf("codex", same), ...clashesOf("codex", linked)]).toEqual([]);
});
