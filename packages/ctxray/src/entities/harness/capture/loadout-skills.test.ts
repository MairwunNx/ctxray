import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import type { Inventory, Skill } from "../inventory.ts";
import type { StaticLoadout } from "../static-loadout.ts";
import type { LoadoutInput } from "./loadout.ts";
import { skillsOf } from "./loadout-skills.ts";

const skill = (path: string): Skill => ({ name: "s", path, dir: "", description: "S", listed: true, body: "" });
const AGENTS = ".agents/skills/s/SKILL.md";
const CODEX = ".codex/skills/s/SKILL.md";

// The snapshot keeps the path the harness named: L4 can't catch a divergence it hides behind L3's twin.
// Claude Code names no path, and OpenCode picks either twin at random: both keep L3's.
test.each<[HarnessId, string | undefined, string]>([
  ["codex", CODEX, CODEX],
  ["gemini-cli", CODEX, CODEX],
  ["opencode", CODEX, AGENTS],
  ["claude-code", undefined, AGENTS],
])("%s naming %p lists %p", (name, named, expected) => {
  const inventory = { skills: [skill(AGENTS), skill(CODEX)], commands: [] } as unknown as Inventory;
  const predicted = { skills: { listed: [{ name: "s", path: AGENTS, tokens: 1 }] } } as unknown as StaticLoadout;
  const input = {
    harness: { name, version: "1" },
    segments: [{ component: "skills", id: "s", text: "- s: S", ...(named && { source: `/w/${named}` }) }],
    inventory,
    predicted,
    work: "/w",
  } as unknown as LoadoutInput;
  expect(skillsOf(input, () => 1).listed.map((one) => one.path)).toEqual([expected]);
});
