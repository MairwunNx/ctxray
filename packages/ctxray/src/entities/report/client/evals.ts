import { plainSubject } from "../digest/subject.ts";
import { type App, harnessTitle, titleOf } from "./app.ts";
import { forest } from "./charts/forest.ts";
import { h } from "./dom.ts";

// Every rate L6 and L7 judged, on one axis, under the test and harness that judged it.
export const evalsView = (app: App) => {
  const rows = app.report.tests.flatMap((test) =>
    test.cells.flatMap((cell) =>
      (cell.stats ?? []).map((stat) => ({
        group: `${harnessTitle(app, cell.harness)} · ${titleOf(app, test)}`,
        label: h("code", {}, plainSubject(stat.subject)),
        rate: stat.rate,
        low: stat.low,
        high: stat.high,
        threshold: stat.threshold,
        verdict: stat.verdict,
        lines: [
          plainSubject(stat.subject),
          app.t("html.runsLoaded", { count: stat.samples, loaded: stat.successes }),
          "min" in stat.threshold ? `min ${stat.threshold.min}` : `max ${stat.threshold.max}`,
          app.t(`status.${stat.verdict}`),
          ...(stat.needed ? [app.t("html.needed", { count: stat.needed })] : []),
        ],
      })),
    ),
  );
  return h(
    "section",
    { class: "card" },
    h("h2", {}, app.t("html.rates")),
    h("p", { class: "hint" }, app.t("html.ratesHint")),
    forest(rows),
  );
};
