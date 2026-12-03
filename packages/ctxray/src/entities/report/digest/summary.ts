import type { Report, ReportCell, ReportTest } from "#shared/contract/index.ts";

export type Problem = { test: ReportTest; cells: ReportCell[] };

const needsLook = (cell: ReportCell) => cell.status === "failed" || cell.status === "inconclusive";

// Tests with a failed or inconclusive cell, those that failed first, each with only the cells worth a look.
export const problemsOf = (report: Report): Problem[] =>
  report.tests
    .map((test) => ({ test, cells: test.cells.filter(needsLook) }))
    .filter((problem) => problem.cells.length > 0)
    .toSorted(
      (a, b) =>
        Number(b.cells.some((cell) => cell.status === "failed")) -
        Number(a.cells.some((cell) => cell.status === "failed")),
    );

export type SkipGroup = { reason: string; missing: string[]; cells: { test: ReportTest; harness: string }[] };

// Skipped cells by why: the reason and what the harness lacks. The largest group first.
export const skipsOf = (report: Report): SkipGroup[] => {
  const groups = new Map<string, SkipGroup>();
  for (const test of report.tests) {
    for (const cell of test.cells.filter((one) => one.status === "skipped")) {
      const reason = cell.reason ?? "unavailable";
      const missing = cell.missing ?? [];
      const key = `${reason}:${missing.join(",")}`;
      const group = groups.get(key) ?? { reason, missing, cells: [] };
      group.cells.push({ test, harness: cell.harness });
      groups.set(key, group);
    }
  }
  return [...groups.values()].toSorted((a, b) => b.cells.length - a.cells.length);
};

export type Tally = { passed: number; failed: number; inconclusive: number; skipped: number };

// One harness's checks: a flaky pass counts as a pass.
export const tallyOf = (report: Report, harness: string): Tally => {
  const tally: Tally = { passed: 0, failed: 0, inconclusive: 0, skipped: 0 };
  for (const test of report.tests) {
    for (const cell of test.cells.filter((one) => one.harness === harness)) {
      tally[cell.status === "flaky" ? "passed" : cell.status] += 1;
    }
  }
  return tally;
};

// The starting context's change against --base, when the run had one.
export const deltaOf = (report: Report, harness: string) => {
  const diff = report.base?.diffs.find((one) => one.harness === harness);
  return diff && diff.total.after - diff.total.before;
};

// Rules and skills no test looked at, once each, however many harnesses list them.
export const untestedOf = (report: Report) => new Set(report.coverage.flatMap((one) => one.untested)).size;
