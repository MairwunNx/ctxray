import { expect, test } from "bun:test";
import { isOn } from "#shared/infra/index.ts";
import type { Inventory } from "../inventory.ts";
import { resolveClaudeCode } from "./resolve.ts";

// 40,000 files in 20,000 folders: a lookup per file in a list of folders took 3.3 s here, a set takes 60 ms.
// The bound leaves room for a slow CI machine.
// A speed test for a developer's machine: shared CI runners are too uneven to time anything on.
test.skipIf(isOn(process.env["CI"]))("a resolve of a monorepo's worth of files stays fast", () => {
  const files = Array.from({ length: 40_000 }, (_, at) => `modules/m${at % 100}/f${at % 20_000}/src/F${at}.kt`);
  const inventory = {
    harness: "claude-code",
    instructions: [{ path: "modules/m1/f1/CLAUDE.md", dir: "modules/m1/f1", kind: "memory", imports: [], text: "x" }],
    skills: [],
    commands: [],
    mcp: [],
    problems: [],
  } as unknown as Inventory;
  const started = performance.now();
  const loadout = resolveClaudeCode(inventory, { cwd: "", files });
  expect(performance.now() - started).toBeLessThan(1_000);
  expect(loadout.rules.map((rule) => rule.path)).toEqual(["modules/m1/f1/CLAUDE.md"]);
});
