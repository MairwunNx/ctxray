import type { App } from "./app.ts";
import { h } from "./dom.ts";

// Ids stay as links name them: `#overview` is the summary, `#context` a harness's loadout, `#diff` the comparison.
export const TABS = ["overview", "tests", "context", "diff", "evals"] as const;
export type Tab = (typeof TABS)[number];

// A report `ctxray diff` wrote: no tests, only the diff.
export const diffOnly = (app: App) => app.report.tests.length === 0 && app.report.base !== undefined;

const loadouts = (app: App) => app.report.harnesses.filter((one) => one.start || one.loadout).length;

// The screens this report has something for: activation needs a rate, the comparison two loadouts or a base.
export const tabsOf = (app: App): Tab[] =>
  TABS.filter((tab) => {
    if (diffOnly(app)) return tab === "diff";
    if (tab === "evals") return app.report.tests.some((test) => test.cells.some((cell) => cell.stats?.length));
    if (tab === "diff") return app.report.base !== undefined || loadouts(app) > 1;
    return true;
  });

const meta = (app: App) => {
  const { report, t } = app;
  const { run } = report;
  const date = new Intl.DateTimeFormat(app.lang, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(report.createdAt),
  );
  const backend = run.backend.name ? `${run.backend.kind} (${run.backend.name})` : run.backend.kind;
  if (diffOnly(app)) return [`ctxray ${report.ctxray}`, date];
  return [
    `ctxray ${report.ctxray}`,
    date,
    t("test.backend", { backend }),
    t("html.seconds", { seconds: Math.round(run.duration / 100) / 10 }),
    ...(run.spend ? [`$${run.spend.usd.toFixed(2)} · ${t("html.tokens", { count: run.spend.tokens })}`] : []),
  ];
};

const COUNTS = [
  ["failed", "✗", "test.failed"],
  ["inconclusive", "~", "test.inconclusives"],
  ["passed", "✓", "test.passed"],
  ["skipped", "○", "test.skipped"],
] as const;

// The run's verdict in one line, on every screen. A zero says nothing and stays out.
const counts = (app: App) => {
  const { summary } = app.report;
  const value = (status: (typeof COUNTS)[number][0]) =>
    status === "passed" ? summary.passed + summary.flaky : summary[status];
  return h(
    "div",
    { class: "counts", title: app.t("html.checksHint") },
    COUNTS.filter(([status]) => value(status) > 0).map(([status, mark, key]) =>
      h("span", { class: `count ${status}` }, h("b", {}, mark), app.t(key, { count: value(status) })),
    ),
  );
};

export const header = (app: App, tab: Tab) => {
  const { report, t } = app;
  const dark = document.documentElement.dataset["theme"] === "dark";
  return h(
    "header",
    { class: "top" },
    h(
      "div",
      { class: "top-row" },
      h(
        "div",
        { class: "brand" },
        h("span", { class: "logo", "aria-hidden": "true" }, "◎"),
        h("h1", {}, report.project.name),
      ),
      h(
        "div",
        { class: "controls" },
        report.langs.length > 1 &&
          h(
            "select",
            {
              class: "control lang",
              "aria-label": t("html.language"),
              onchange: (event) => app.set({ lang: (event.target as HTMLSelectElement).value }),
            },
            report.langs.map((lang) => h("option", { value: lang, selected: lang === app.lang }, lang.toUpperCase())),
          ),
        h(
          "button",
          {
            class: "control theme",
            "aria-label": t("html.theme"),
            onclick: () => app.set({ theme: dark ? "light" : "dark" }),
          },
          dark ? "☀" : "☾",
        ),
      ),
    ),
    h("p", { class: "meta" }, meta(app).join("  ·  ")),
    !diffOnly(app) && counts(app),
    h(
      "nav",
      { class: "tabs", role: "tablist" },
      tabsOf(app).map((one) =>
        h(
          "button",
          {
            role: "tab",
            "aria-selected": one === tab,
            class: one === tab ? "tab on" : "tab",
            onclick: () => app.set({ tab: one }),
          },
          t(`html.tab.${one}`),
        ),
      ),
    ),
  );
};
