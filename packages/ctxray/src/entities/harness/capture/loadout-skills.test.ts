import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Inventory } from "../inventory.ts";
import type { LoadoutInput } from "./loadout.ts";
import { skillsOf } from "./loadout-skills.ts";

// Codex 0.175.0 lists a skill under the real path of its root: with `.agents/skills` a link to
// `../.claude/skills`, its roots table says `r1` = `/private/var/…/work/.claude/skills` on macOS.
const work = mkdtempSync(join(tmpdir(), "ctxray-skills-"));
mkdirSync(join(work, ".claude/skills/update-deps"), { recursive: true });
writeFileSync(join(work, ".claude/skills/update-deps/SKILL.md"), "---\nname: update-deps\n---\n");
mkdirSync(join(work, ".agents"));
symlinkSync("../.claude/skills", join(work, ".agents/skills"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const path = ".agents/skills/update-deps/SKILL.md";

test.each([
  ["the path L3 has", join(work, path)],
  ["the real path the link leads to", join(realpathSync(work), ".claude/skills/update-deps/SKILL.md")],
])("a skill Codex names by %s is the project's skill", (_, source) => {
  const input = {
    harness: { name: "codex", version: "0.175.0", model: "gpt-5.5" },
    segments: [{ component: "skills", id: "update-deps", text: "- update-deps: Updates.", source }],
    inventory: { skills: [{ name: "update-deps", path, dir: ".agents/skills" }], commands: [] },
    predicted: { skills: { listed: [{ name: "update-deps", path }] } },
    work,
  } as unknown as LoadoutInput & { inventory: Inventory };
  const { listed } = skillsOf(input, (text) => text.length);
  expect(listed.map(({ name, path, builtin }) => ({ name, path, builtin }))).toEqual([
    { name: "update-deps", path, builtin: undefined },
  ]);
});
