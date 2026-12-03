import { type CompareRow, compareRows, differs } from "../digest/compare.ts";
import { harnessPieces } from "../digest/pieces.ts";
import { type App, colorOf, harnessTitle, signed } from "./app.ts";
import { h } from "./dom.ts";

const view = { onlyDifferences: true };

const rowView = (app: App, row: CompareRow) =>
  h(
    "tr",
    { class: row.total ? "total-row" : "item-row" },
    h(
      "td",
      {},
      row.total
        ? [
            h("span", { class: "swatch", style: `background:${colorOf(row.component)}` }),
            app.t(`html.component.${row.component}`),
          ]
        : h("code", {}, row.label),
    ),
    row.tokens.map((value) =>
      h("td", { class: value === undefined ? "num absent" : "num" }, value === undefined ? "—" : app.num(value)),
    ),
  );

// What each harness of the run gets, side by side: totals by component, and the project's rules, skills, and MCP.
const between = (app: App, rerender: () => void) => {
  const columns = app.report.harnesses.flatMap((harness) => {
    const data = harnessPieces(harness);
    return data ? [{ harness: harness.id, title: harness.title, total: data.total, pieces: data.pieces }] : [];
  });
  if (columns.length < 2) return false;
  const rows = compareRows(columns).filter((row) => !view.onlyDifferences || differs(row));
  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", {}, app.t("html.betweenHarnesses")),
      h(
        "button",
        {
          class: view.onlyDifferences ? "chip on" : "chip",
          onclick: () => {
            view.onlyDifferences = !view.onlyDifferences;
            rerender();
          },
        },
        app.t("html.onlyDifferences"),
      ),
    ),
    h(
      "div",
      { class: "scroll" },
      h(
        "table",
        { class: "grid compare" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", {}, ""),
            columns.map((column) => h("th", { class: "num" }, column.title)),
          ),
        ),
        h(
          "tbody",
          {},
          h(
            "tr",
            { class: "grand-row" },
            h("td", {}, app.t("report.total")),
            columns.map((column) => h("td", { class: "num" }, app.num(column.total))),
          ),
          rows.map((row) => rowView(app, row)),
        ),
      ),
    ),
  );
};

// The loadout against --base: the harnesses that changed with what changed, the rest in one line.
const againstBase = (app: App) => {
  const { base } = app.report;
  if (!base) return false;
  const changed = base.diffs.filter((diff) => diff.changes.length > 0 || diff.total.after !== diff.total.before);
  const same = base.diffs.filter((diff) => !changed.includes(diff)).map((diff) => harnessTitle(app, diff.harness));
  return h(
    "div",
    { class: "card" },
    h("h2", {}, app.t("report.against", { ref: base.ref })),
    changed.length === 0 && h("p", { class: "hint" }, app.t("html.noChanges")),
    changed.map((diff) => {
      const delta = diff.total.after - diff.total.before;
      return h(
        "div",
        { class: "base-diff" },
        h(
          "h3",
          {},
          harnessTitle(app, diff.harness),
          h("span", { class: `delta ${delta > 0 ? "up" : "down"}` }, signed(app, delta)),
        ),
        h(
          "table",
          { class: "grid" },
          h(
            "tbody",
            {},
            diff.changes.map((change) => {
              const kind = change.before === undefined ? "added" : change.after === undefined ? "removed" : "changed";
              return h(
                "tr",
                { class: kind },
                h("td", {}, app.t(`html.component.${change.component}`)),
                h("td", {}, h("code", {}, change.id)),
                h("td", { class: "num" }, signed(app, (change.after ?? 0) - (change.before ?? 0))),
                h("td", { class: "muted" }, app.t(`html.change.${kind}`)),
              );
            }),
          ),
        ),
      );
    }),
    changed.length > 0 && same.length > 0 && h("p", { class: "hint" }, app.t("html.unchanged", { harnesses: same })),
  );
};

export const diffView = (app: App, rerender: () => void) =>
  h("section", { class: "screen" }, againstBase(app), between(app, rerender));
