import type { ReportCell, ReportTest } from "#shared/contract/index.ts";
import { type App, titleOf } from "./app.ts";
import { detailsView } from "./details.ts";
import { h } from "./dom.ts";

const MARKS = { passed: "✓", flaky: "✓", failed: "✗", skipped: "○", inconclusive: "~" } as const;
const FILTERS = ["problems", "all", "failed", "inconclusive", "skipped"] as const;
type Filter = (typeof FILTERS)[number];

const view = { filter: undefined as Filter | undefined, query: "", open: new Set<string>() };

const passes = (cell: ReportCell) => cell.status === "passed" || cell.status === "flaky";

// Problems first: the passes wait behind “All”. A run without problems shows everything.
const filterOf = (app: App): Filter =>
  view.filter ?? (app.report.tests.some((test) => test.cells.some((cell) => !passes(cell))) ? "problems" : "all");

export const showAllTests = (app: App) => {
  view.filter = "all";
  app.set({ tab: "tests" });
};

const matches = (app: App, test: ReportTest, filter: Filter) =>
  (filter === "all" || test.cells.some((cell) => (filter === "problems" ? !passes(cell) : cell.status === filter))) &&
  titleOf(app, test).toLowerCase().includes(view.query.toLowerCase());

const headingOf = (app: App, test: ReportTest) =>
  test.check ? app.t("test.checks") : (test.suites[0] ?? test.file ?? "");

const markCell = (app: App, cell: ReportCell | undefined) => {
  if (!cell) return h("td", { class: "mark none", title: app.t("html.notForHarness") }, "—");
  const stat = cell.stats?.[0];
  return h(
    "td",
    { class: `mark ${cell.status}`, title: app.t(`status.${cell.status}`) },
    MARKS[cell.status],
    stat && h("span", { class: "rate" }, ` ${stat.rate.toFixed(2)}`),
  );
};

// The matrix of test × harness, grouped like the terminal: a row per test, a column per harness, details below.
export const testsView = (app: App, rerender: () => void) => {
  const { report, t } = app;
  const filter = filterOf(app);
  const harnesses = report.harnesses.map((harness) => harness.id);
  let heading: string | undefined;
  const rows = report.tests
    .filter((test) => matches(app, test, filter))
    .flatMap((test) => {
      const group = headingOf(app, test);
      const head =
        group !== heading ? [h("tr", { class: "group" }, h("th", { colspan: harnesses.length + 2 }, group))] : [];
      heading = group;
      const open = view.open.has(test.id);
      const toggle = () => {
        if (open) view.open.delete(test.id);
        else view.open.add(test.id);
        rerender();
      };
      const row = h(
        "tr",
        { class: open ? "test open" : "test", tabindex: 0, onclick: toggle },
        h("td", { class: "badge-cell" }, h("span", { class: "badge" }, test.layer)),
        h("td", { class: "test-title" }, titleOf(app, test)),
        harnesses.map((id) =>
          markCell(
            app,
            test.cells.find((one) => one.harness === id),
          ),
        ),
      );
      const details = open
        ? [h("tr", { class: "details-row" }, h("td", { colspan: harnesses.length + 2 }, detailsView(app, test)))]
        : [];
      return [...head, row, ...details];
    });
  const pick = (one: Filter) => () => {
    view.filter = one;
    rerender();
  };
  return h(
    "section",
    { class: "card" },
    h(
      "div",
      { class: "toolbar" },
      h(
        "div",
        { class: "chips" },
        FILTERS.map((one) =>
          h(
            "button",
            { class: one === filter ? "chip on" : "chip", onclick: pick(one) },
            one === "all" ? t("html.all") : one === "problems" ? t("html.filter.problems") : t(`status.${one}`),
          ),
        ),
      ),
      h("input", {
        type: "search",
        placeholder: t("html.search"),
        value: view.query,
        oninput: (event) => {
          view.query = (event.target as HTMLInputElement).value;
          rerender();
        },
      }),
    ),
    h(
      "div",
      { class: "scroll" },
      h(
        "table",
        { class: "matrix" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", {}, ""),
            h("th", {}, t("html.test")),
            harnesses.map((id) => h("th", { class: "mark" }, id)),
          ),
        ),
        h(
          "tbody",
          {},
          rows.length > 0
            ? rows
            : h("tr", {}, h("td", { colspan: harnesses.length + 2, class: "muted" }, t("html.nothing"))),
        ),
      ),
    ),
    h("p", { class: "hint" }, t("html.checksHint")),
  );
};
