import type { Report, ReportFailure, ReportTest } from "#shared/contract/index.ts";

export type FlatCell = { test: ReportTest; cell: ReportTest["cells"][number] };

// Every cell of the matrix, a test on one harness, in report order.
export const cellsOf = (report: Report): FlatCell[] =>
  report.tests.flatMap((test) => test.cells.map((cell) => ({ test, cell })));

// “payments › context budget”, or the check's name for ctxray's own.
export const titleOf = (test: ReportTest) => [...test.suites, test.name].filter((part) => part !== "").join(" › ");

// Words a message key and its params in the reader's language.
export type Label = (key: string, params?: Record<string, string>) => string;

// A check's id with the wiki page on it, as plain text.
export const plainRule = (rule: string, label: Label) => `${rule}, ${label("lint.docs", { rule })}`;

// The failure as plain lines: its message, its labelled lines, and the problems it lists, each check with its page.
export const failureText = (
  failure: ReportFailure,
  label: Label,
  ruleText: (rule: string) => string = (rule) => plainRule(rule, label),
): string[] => [
  ...(failure.message === "" ? [] : [failure.message]),
  ...failure.lines.map((line) => `${label(line.label)}: ${line.value}`),
  ...(failure.problems ?? []).map((problem) => {
    const where = problem.path === undefined ? "" : `${problem.path}${problem.line ? `:${problem.line}` : ""}: `;
    return `${where}${problem.message}${problem.rule ? ` (${ruleText(problem.rule)})` : ""}`;
  }),
  ...(failure.where ? [failure.where] : []),
];
