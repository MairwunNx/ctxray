import { skipsOf } from "../digest/summary.ts";
import { type App, titleOf } from "./app.ts";
import { h } from "./dom.ts";

let expanded = false;

// Skipped checks, folded: why, how many, and on a click which.
export const skipsCard = (app: App) => {
  const groups = skipsOf(app.report);
  const count = groups.reduce((sum, group) => sum + group.cells.length, 0);
  if (count === 0) return false;
  return h(
    "details",
    {
      class: "card fold",
      open: expanded,
      ontoggle: (event) => {
        expanded = (event.target as HTMLDetailsElement).open;
      },
    },
    h(
      "summary",
      { class: "fold-summary" },
      h("span", { class: "fold-title" }, app.t("html.skipped", { count })),
      h(
        "span",
        { class: "fold-hint" },
        groups.map((group) => `${group.cells.length} — ${app.t(`html.reason.${group.reason}`)}`).join(" · "),
      ),
    ),
    groups.map((group) =>
      h(
        "div",
        { class: "skip-group" },
        h(
          "h3",
          {},
          app.t(`html.reason.${group.reason}`),
          group.missing.length > 0 && h("span", { class: "muted" }, `: ${group.missing.join(", ")}`),
        ),
        h(
          "ul",
          { class: "plain-list" },
          group.cells.map((one) =>
            h("li", {}, h("span", { class: "pill harness" }, one.harness), h("span", {}, titleOf(app, one.test))),
          ),
        ),
      ),
    ),
  );
};
