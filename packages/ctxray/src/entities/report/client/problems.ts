import { type Problem, problemsOf } from "../digest/summary.ts";
import { type App, titleOf } from "./app.ts";
import { causeOf, cellDetail, failureView } from "./details.ts";
import { h } from "./dom.ts";

const open = new Set<string>();

const MARKS = { failed: "✗", inconclusive: "~" } as const;

const problemRow = (app: App, problem: Problem, rerender: () => void) => {
  const { test, cells } = problem;
  const expanded = open.has(test.id);
  const worst = cells.some((cell) => cell.status === "failed") ? "failed" : "inconclusive";
  return h(
    "li",
    { class: `problem ${worst}` },
    h(
      "button",
      {
        class: "problem-head",
        "aria-expanded": expanded,
        onclick: () => {
          if (expanded) open.delete(test.id);
          else open.add(test.id);
          rerender();
        },
      },
      h("span", { class: `mark ${worst}` }, MARKS[worst]),
      h("span", { class: "badge" }, test.layer),
      h("span", { class: "problem-title" }, titleOf(app, test)),
      h("span", { class: expanded ? "chevron open" : "chevron" }, "›"),
    ),
    h(
      "ul",
      { class: "causes" },
      cells.map((cell) =>
        h(
          "li",
          {},
          h("span", { class: "pill harness" }, cell.harness),
          h("span", { class: "cause" }, causeOf(app, cell)),
        ),
      ),
    ),
    expanded &&
      h(
        "div",
        { class: "details problem-details" },
        cells.map((cell) => cellDetail(app, cell)),
      ),
  );
};

// What broke, first thing on the page: each test with its cause on every harness, details on a click.
export const problemsCard = (app: App, rerender: () => void) => {
  const { report, t } = app;
  const problems = problemsOf(report);
  if (problems.length === 0 && report.broken.length === 0)
    return h(
      "div",
      { class: "card all-good" },
      h("span", { class: "mark passed" }, "✓"),
      t("html.allPassed", { count: report.summary.passed + report.summary.flaky }),
    );
  return h(
    "div",
    { class: "card" },
    h("h2", {}, t("html.whatFailed")),
    h(
      "ul",
      { class: "problem-list" },
      report.broken.map((one) =>
        h(
          "li",
          { class: "problem failed" },
          h(
            "div",
            { class: "problem-head static" },
            h("span", { class: "mark failed" }, "✗"),
            h("code", { class: "problem-title" }, one.file),
          ),
          h("div", { class: "causes" }, h("span", { class: "muted" }, t("test.broken")), failureView(app, one.failure)),
        ),
      ),
      problems.map((problem) => problemRow(app, problem, rerender)),
    ),
  );
};
