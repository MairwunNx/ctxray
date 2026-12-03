import { deltaOf, tallyOf } from "../digest/summary.ts";
import { type App, signed, tokens } from "./app.ts";
import { h } from "./dom.ts";

const MARKS = [
  ["failed", "✗"],
  ["inconclusive", "~"],
  ["passed", "✓"],
  ["skipped", "○"],
] as const;

// One line per harness: its checks, its starting context, and the change against --base. A click opens its loadout.
export const harnessesCard = (app: App) => {
  const { report, t } = app;
  return h(
    "div",
    { class: "card" },
    h("h2", {}, t("html.harnesses")),
    h(
      "div",
      { class: "harness-rows" },
      report.harnesses.map((harness) => {
        const tally = tallyOf(report, harness.id);
        const delta = deltaOf(report, harness.id);
        const total = harness.start?.tokens.total ?? harness.loadout?.total;
        return h(
          "button",
          { class: "harness-row", onclick: () => app.set({ tab: "context", harness: harness.id }) },
          h(
            "span",
            { class: "harness-name" },
            h("strong", {}, harness.title),
            h("span", { class: "muted" }, harness.id),
          ),
          h(
            "span",
            { class: "tally" },
            MARKS.filter(([status]) => tally[status] > 0).map(([status, mark]) =>
              h("span", { class: `mark ${status}`, title: t(`status.${status}`) }, `${mark} ${app.num(tally[status])}`),
            ),
          ),
          h(
            "span",
            { class: "num" },
            total === undefined ? "—" : tokens(app, total, harness.start?.tokens.exact ?? false),
          ),
          h(
            "span",
            { class: `num delta ${delta && delta > 0 ? "up" : "down"}` },
            delta !== undefined && delta !== 0 && report.base
              ? t("html.delta", { delta: signed(app, delta), ref: report.base.ref })
              : "",
          ),
          h("span", { class: "chevron" }, "→"),
        );
      }),
    ),
  );
};
