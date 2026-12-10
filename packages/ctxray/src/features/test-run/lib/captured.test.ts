import { expect, test } from "bun:test";
import type { StaticLoadout } from "#entities/harness/index.ts";
import { skillPathOf } from "./captured.ts";

// L3 for OpenCode in the capture fixture: `refunds` in two folders, one of them by chance, `payouts` in one.
const predicted = {
  skills: {
    listed: [
      { name: "refunds", path: ".claude/skills/refunds/SKILL.md", oneOf: true, tokens: 1 },
      { name: "refunds", path: ".agents/skills/refunds/SKILL.md", oneOf: true, tokens: 1 },
      { name: "payouts", path: ".claude/skills/payouts/SKILL.md", tokens: 1 },
    ],
    loaded: [],
  },
} as unknown as StaticLoadout;
const COPIES = [".agents/skills/refunds/SKILL.md", ".claude/skills/refunds/SKILL.md"];

// Either copy the harness picks reads as the same snapshot value, anything else keeps its own path.
test.each<[string, { name: string; path: string; builtin?: boolean }, StaticLoadout | undefined, string | string[]]>([
  ["the first copy", { name: "refunds", path: ".claude/skills/refunds/SKILL.md" }, predicted, COPIES],
  ["the second copy", { name: "refunds", path: ".agents/skills/refunds/SKILL.md" }, predicted, COPIES],
  [
    "a path outside the copies",
    { name: "refunds", path: "app/.agents/skills/refunds/SKILL.md" },
    predicted,
    "app/.agents/skills/refunds/SKILL.md",
  ],
  [
    "a skill in one folder",
    { name: "payouts", path: ".claude/skills/payouts/SKILL.md" },
    predicted,
    ".claude/skills/payouts/SKILL.md",
  ],
  [
    "a skill L3 doesn't know",
    { name: "release", path: ".claude/skills/release/SKILL.md" },
    predicted,
    ".claude/skills/release/SKILL.md",
  ],
  ["the harness's own skill", { name: "init", path: "", builtin: true }, predicted, "builtin"],
  [
    "no prediction",
    { name: "refunds", path: ".claude/skills/refunds/SKILL.md" },
    undefined,
    ".claude/skills/refunds/SKILL.md",
  ],
])("snapshot path of %s", (_, skill, l3, expected) => {
  expect(skillPathOf({ ...skill, tokens: 1 }, l3)).toEqual(expected);
});
