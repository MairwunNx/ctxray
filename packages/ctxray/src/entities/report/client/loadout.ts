import { groupsOf, type Mark } from "../digest/groups.ts";
import { harnessPieces } from "../digest/pieces.ts";
import { type App, colorOf, peakOf, titleOf, tokens } from "./app.ts";
import { stackedBar } from "./charts/bars.ts";
import { h } from "./dom.ts";
import { loadoutTable, type TableView } from "./loadout-table.ts";

const view: TableView = { mark: undefined as Mark | undefined, toggled: new Set<string>() };

export const showUntested = (app: App) => {
  view.mark = "untested";
  app.set({ tab: "context" });
};

// One harness's loadout: the start as one bar by component, where the largest session went, every piece and why.
export const loadoutView = (app: App, rerender: () => void) => {
  const { t, report } = app;
  const candidates = report.harnesses.filter((one) => harnessPieces(one));
  const harness = candidates.find((one) => one.id === app.prefs.harness) ?? candidates[0];
  const data = harness && harnessPieces(harness);
  if (!harness || !data) return h("section", { class: "card muted" }, t("html.noContext"));
  const coverage = report.coverage.find((one) => one.harness === harness.id);
  const { groups, outside } = groupsOf(data.pieces, coverage);
  const session = peakOf(report, harness.id);
  const exact = harness.start?.tokens.exact ?? false;
  const method = harness.start?.tokens.method;
  const sum = groups.reduce((total, group) => total + group.tokens, 0);
  return h(
    "section",
    { class: "screen" },
    h(
      "div",
      { class: "chips" },
      candidates.map((one) =>
        h(
          "button",
          { class: one.id === harness.id ? "chip on" : "chip", onclick: () => app.set({ harness: one.id }) },
          one.title,
        ),
      ),
    ),
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "loadout-head" },
        h("h2", {}, harness.title),
        h("span", { class: "loadout-total" }, tokens(app, data.total, exact)),
      ),
      h(
        "p",
        { class: "hint" },
        harness.start ? t("html.mode", { mode: harness.start.mode }) : t("html.predicted"),
        method && ` · ${exact ? t("html.exact", { method }) : t("html.approx", { method })}`,
      ),
      h(
        "div",
        { class: "loadout-bar" },
        stackedBar(
          groups.map((group) => ({
            label: t(`html.component.${group.component}`),
            value: group.tokens,
            color: colorOf(group.component),
          })),
          sum,
          app.num,
        ),
      ),
      h(
        "ul",
        { class: "legend-inline" },
        groups.map((group) =>
          h(
            "li",
            {},
            h("span", { class: "swatch", style: `background:${colorOf(group.component)}` }),
            t(`html.component.${group.component}`),
            h("span", { class: "num" }, app.num(group.tokens)),
          ),
        ),
      ),
      h(
        "div",
        { class: "notes" },
        h("p", { class: "hint" }, harness.start ? t("html.startNote") : t("html.predictedNote")),
        session &&
          h(
            "p",
            { class: "hint" },
            t("html.peakNote", {
              tokens: tokens(app, session.peak.tokens.total, session.peak.tokens.exact),
              test: titleOf(app, session.test),
            }),
          ),
      ),
    ),
    loadoutTable(app, groups, outside, harness.id, view, rerender),
  );
};
