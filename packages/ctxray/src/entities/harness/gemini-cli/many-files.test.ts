import { expect, test } from "bun:test";
import { isOn } from "#shared/infra/index.ts";
import type { Inventory } from "../inventory.ts";
import { resolveGeminiCli } from "./resolve.ts";

// A glob resolves once per file, and each answer counts the context files on the way with the Gemma vocabulary.
// Counting the same texts anew took 17 minutes for 50,000 files of a monorepo. A count is kept per text now:
// 5,000 files take well under a second. The bound leaves room for a slow CI machine and the vocabulary's load.
// A speed test for a developer's machine: shared CI runners are too uneven to time anything on.
test.skipIf(isOn(process.env["CI"]))("a resolve per file counts each context file once", () => {
  const dirs = ["", "app", "app/src", "app/src/main", "app/src/main/kotlin"];
  const inventory = {
    harness: "gemini-cli",
    instructions: dirs.map((dir) => ({
      path: dir === "" ? "GEMINI.md" : `${dir}/GEMINI.md`,
      dir,
      kind: "memory",
      imports: [],
      text: `Rules for ${dir || "the root"}: keep functions small and name things for what they do.\n`.repeat(300),
    })),
    skills: [],
    commands: [],
    mcp: [],
    problems: [],
  } as unknown as Inventory;
  const started = performance.now();
  const loadouts = Array.from({ length: 5_000 }, (_, at) =>
    resolveGeminiCli(inventory, { cwd: "", files: [`app/src/main/kotlin/F${at}.kt`] }),
  );
  expect(performance.now() - started).toBeLessThan(5_000);
  expect(loadouts.at(-1)?.rules.map((rule) => rule.tokens)).toEqual(loadouts[0]?.rules.map((rule) => rule.tokens));
});
