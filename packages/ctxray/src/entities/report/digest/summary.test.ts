import { expect, test } from "bun:test";
import type { Report, ReportCell } from "#shared/contract/index.ts";
import { REPORT } from "../report.fixture.ts";
import { deltaOf, problemsOf, skipsOf, tallyOf, untestedOf } from "./summary.ts";

const cell = (
  harness: ReportCell["harness"],
  status: ReportCell["status"],
  extra: Partial<ReportCell> = {},
): ReportCell => ({
  harness,
  status,
  attempts: 1,
  duration: 1,
  ...extra,
});

const withTests = (cells: ReportCell[][]): Report => ({
  ...REPORT,
  tests: cells.map((row, index) => ({ id: `t${index}`, suites: [], name: `t${index}`, layer: "L4", cells: row })),
});

test("problems: failed tests first, then inconclusive ones, each with only the cells worth a look", () => {
  const report = withTests([
    [cell("claude-code", "inconclusive"), cell("codex", "passed")],
    [cell("claude-code", "passed"), cell("codex", "skipped")],
    [cell("claude-code", "failed"), cell("codex", "inconclusive"), cell("gemini-cli", "passed")],
  ]);
  expect(problemsOf(report).map((one) => [one.test.id, one.cells.map((c) => c.harness)])).toEqual([
    ["t2", ["claude-code", "codex"]],
    ["t0", ["claude-code"]],
  ]);
});

test("skips group by reason and what the harness lacks, the largest group first", () => {
  const report = withTests([
    [cell("claude-code", "skipped", { reason: "backend" }), cell("codex", "skipped", { reason: "backend" })],
    [cell("codex", "skipped", { reason: "unsupported", missing: ["pathRules"] })],
    [cell("gemini-cli", "skipped", { reason: "unsupported", missing: ["skills"] })],
  ]);
  expect(skipsOf(report).map((one) => [one.reason, one.missing, one.cells.length])).toEqual([
    ["backend", [], 2],
    ["unsupported", ["pathRules"], 1],
    ["unsupported", ["skills"], 1],
  ]);
});

test.each([
  ["claude-code", { passed: 1, failed: 0, inconclusive: 1, skipped: 0 }],
  ["codex", { passed: 0, failed: 1, inconclusive: 0, skipped: 1 }],
  ["gemini-cli", { passed: 0, failed: 0, inconclusive: 0, skipped: 0 }],
])("tally of %s", (harness, tally) => {
  expect(tallyOf(REPORT, harness)).toEqual(tally);
});

test("a flaky pass counts as a pass", () => {
  expect(tallyOf(withTests([[cell("claude-code", "flaky")]]), "claude-code").passed).toBe(1);
});

test.each([
  ["claude-code", 200],
  ["codex", undefined],
])("the change of %s against the base", (harness, delta) => {
  expect(deltaOf(REPORT, harness)).toBe(delta);
});

test("untested files count once, however many harnesses list them", () => {
  const coverage = REPORT.coverage[0];
  if (!coverage) throw new Error("the fixture has coverage");
  const report: Report = {
    ...REPORT,
    coverage: [
      { ...coverage, untested: ["a.md", "b.md"] },
      { ...coverage, harness: "codex", untested: ["b.md", "c.md"] },
    ],
  };
  expect(untestedOf(report)).toBe(3);
});
