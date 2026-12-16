import { expect, test } from "bun:test";
import type { StaticLoadout } from "#entities/harness/index.ts";
import { snapshotSkillOf } from "./captured.ts";

// L3 for OpenCode in the capture fixture: `refunds` in two folders, one of them by chance, `payouts` in one.
const opencode = {
  harness: "opencode",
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

// L3 for Cursor CLI: one folder in two roots, its copies under two names.
const cursor = {
  harness: "cursor-cli",
  skills: {
    listed: [
      { name: "build", path: "app/.claude/skills/build/SKILL.md", oneOf: true, tokens: 1 },
      { name: "android-build", path: "app/.agents/skills/build/SKILL.md", oneOf: true, tokens: 1 },
    ],
    loaded: [],
  },
} as unknown as StaticLoadout;
const FOLDER = ["app/.agents/skills/build/SKILL.md", "app/.claude/skills/build/SKILL.md"];

type Case = [string, { name: string; path: string; builtin?: boolean }, StaticLoadout | undefined, unknown[]];

// Either copy the harness picks reads as the same snapshot entry, anything else keeps its own name and path.
test.each<Case>([
  ["the first copy", { name: "refunds", path: ".claude/skills/refunds/SKILL.md" }, opencode, ["refunds", COPIES]],
  ["the second copy", { name: "refunds", path: ".agents/skills/refunds/SKILL.md" }, opencode, ["refunds", COPIES]],
  [
    "a path outside the copies",
    { name: "refunds", path: "app/.agents/skills/refunds/SKILL.md" },
    opencode,
    ["refunds", "app/.agents/skills/refunds/SKILL.md"],
  ],
  [
    "a skill in one folder",
    { name: "payouts", path: ".claude/skills/payouts/SKILL.md" },
    opencode,
    ["payouts", ".claude/skills/payouts/SKILL.md"],
  ],
  [
    "a skill L3 doesn't know",
    { name: "release", path: ".claude/skills/release/SKILL.md" },
    opencode,
    ["release", ".claude/skills/release/SKILL.md"],
  ],
  ["the harness's own skill", { name: "init", path: "", builtin: true }, opencode, ["init", "builtin"]],
  [
    "no prediction",
    { name: "refunds", path: ".claude/skills/refunds/SKILL.md" },
    undefined,
    ["refunds", ".claude/skills/refunds/SKILL.md"],
  ],
  [
    "Cursor's first copy",
    { name: "build", path: "app/.claude/skills/build/SKILL.md" },
    cursor,
    ["android-build | build", FOLDER],
  ],
  [
    "Cursor's second copy",
    { name: "android-build", path: "app/.agents/skills/build/SKILL.md" },
    cursor,
    ["android-build | build", FOLDER],
  ],
  [
    "Cursor's skill of another folder",
    { name: "build", path: ".claude/skills/build/SKILL.md" },
    cursor,
    ["build", ".claude/skills/build/SKILL.md"],
  ],
])("snapshot entry of %s", (_, skill, l3, expected) => {
  expect(snapshotSkillOf({ ...skill, tokens: 1 }, l3)).toEqual(expected as [string, string]);
});
