import { expect, test } from "bun:test";
import { findingId, problem } from "#entities/harness/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import type { Item } from "./findings.ts";
import { type Outcome, outcomesOf } from "./outcomes.ts";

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

// `unread` has a fix for the skills of .github/skills only: any other unread file needs someone who knows it.
test.each<[MessageKey, string, Outcome["status"], object]>([
  ["reach.copilotSkills", ".github/skills", "fixed", {}],
  ["reach.nowhereSkills", ".agents/streams/skills", "manual", { reason: { key: "fix.manual.meaning" } }],
  ["reach.nowhere", ".agents/rules/style.md", "manual", { reason: { key: "fix.manual.meaning" } }],
])("%s is %s", (key, path, status, rest) => {
  const found = problem(key, "error", path, { harness: "Codex", count: 1 });
  const [outcome] = outcomesOf([{ harness: "codex", problem: found }], {
    after: [],
    edits: [],
    skipped: new Map(),
    harmful: new Map(),
  });
  expect({ status: outcome?.status, ...(outcome?.reason ? { reason: outcome.reason } : {}) }).toEqual({
    status,
    ...rest,
  });
});
