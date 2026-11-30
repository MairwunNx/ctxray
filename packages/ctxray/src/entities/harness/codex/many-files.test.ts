import { expect, test } from "bun:test";
import { isOn } from "#shared/infra/index.ts";
import type { Inventory } from "../inventory.ts";
import { resolveCodex } from "./resolve.ts";

// Codex's chain and listing don't depend on the files, yet a glob asks once per file. With descriptions over
// the listing's budget, each answer shared it out a character at a time: 50,000 files of a monorepo took ten
// minutes. Now 2,000 answers take milliseconds. The bound leaves room for a slow CI machine.
// A speed test for a developer's machine: shared CI runners are too uneven to time anything on.
test.skipIf(isOn(process.env["CI"]))("a resolve per file stays fast when the skill listing is over its budget", () => {
  const skills = Array.from({ length: 60 }, (_, at) => ({
    name: `skill-${at}`,
    path: `.agents/skills/skill-${at}/SKILL.md`,
    dir: "",
    description: `Builds and checks module ${at}. `.repeat(40),
    listed: true,
    body: "",
  }));
  const inventory = {
    harness: "codex",
    instructions: [{ path: "AGENTS.md", dir: "", kind: "agents", imports: [], text: "Run the checks." }],
    skills,
    commands: [],
    mcp: [],
    problems: [],
  } as unknown as Inventory;
  const started = performance.now();
  const loadouts = Array.from({ length: 2_000 }, (_, at) =>
    resolveCodex(inventory, { cwd: "", files: [`src/F${at}.kt`] }),
  );
  expect(performance.now() - started).toBeLessThan(1_000);
  expect(loadouts.at(-1)?.skills.listed).toEqual(loadouts[0]?.skills.listed);
});
