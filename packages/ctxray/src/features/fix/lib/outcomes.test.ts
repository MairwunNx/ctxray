import { expect, test } from "bun:test";
import { findingId, problem } from "#entities/harness/index.ts";
import type { Item } from "./findings.ts";
import { outcomesOf } from "./outcomes.ts";

const finding = problem("reach.differsMany", "warning", "CLAUDE.md", { harness: "Gemini CLI", by: ["Claude Code"] });
const items: Item[] = [{ harness: "gemini-cli", problem: finding }];

// A finding of no one file, or the last attempt that takes every fix back, blames ".": no path to name then.
test.each<[string[], string, { paths: string[] } | undefined]>([
  [["."], "fix.newFindingsAnywhere", undefined],
  [["GEMINI.md", "."], "fix.newFindings", { paths: ["GEMINI.md"] }],
])("a fix taken back for %j says %s", (paths, key, params) => {
  const harmful = new Map([[findingId(finding), paths]]);
  const [outcome] = outcomesOf(items, { after: [], edits: [], skipped: new Map(), harmful });
  expect(outcome?.reason as unknown).toEqual(params ? { key, params } : { key });
});
