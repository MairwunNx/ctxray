import { untestedOf } from "../digest/summary.ts";
import type { App } from "./app.ts";
import { h } from "./dom.ts";
import { harnessesCard } from "./harnesses.ts";
import { showUntested } from "./loadout.ts";
import { problemsCard } from "./problems.ts";
import { skipsCard } from "./skips.ts";
import { showAllTests } from "./tests.ts";

// Links to the rest: the passes on the Tests screen, the untested rules and skills on the Loadout screen.
const more = (app: App) => {
  const { report, t } = app;
  const passed = report.summary.passed + report.summary.flaky;
  const untested = untestedOf(report);
  const failed = report.summary.failed + report.summary.inconclusive;
  const links = [
    failed > 0 &&
      passed > 0 &&
      h("button", { class: "link", onclick: () => showAllTests(app) }, `${t("html.morePassed", { count: passed })} →`),
    untested > 0 &&
      h("button", { class: "link", onclick: () => showUntested(app) }, `${t("html.untested", { count: untested })} →`),
  ].filter(Boolean);
  return links.length > 0 && h("div", { class: "more" }, links);
};

// The summary: what failed and why, each harness in a line, what was skipped, where to look next.
export const overview = (app: App, rerender: () => void) =>
  h("section", { class: "screen" }, problemsCard(app, rerender), harnessesCard(app), skipsCard(app), more(app));
