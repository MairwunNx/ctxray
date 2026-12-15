import { type Group, MARKS, type Mark, type Row, withMark } from "../digest/groups.ts";
import { type App, colorOf } from "./app.ts";
import { h } from "./dom.ts";

export type TableView = { mark: Mark | undefined; toggled: Set<string> };

// The reader changes rules, skills, MCP, and commands. The harness's own prompt and tools start folded.
const FOLDED = new Set(["system", "tools", "framing", "messages"]);

const marks = (app: App, list: readonly Mark[], row?: Pick<Row, "builtin" | "lostTo">) =>
  h(
    "span",
    { class: "marks" },
    row?.builtin && h("span", { class: "pill" }, app.t("html.mark.builtin")),
    row?.lostTo && h("span", { class: "pill lost" }, app.t("html.mark.lost")),
    list.map((mark) => h("span", { class: `pill ${mark}` }, app.t(`html.mark.${mark}`))),
  );

const why = (app: App, row: Row) =>
  row.lostTo
    ? [h("span", {}, app.t("mcp.lostTo", { by: row.lostTo }))]
    : row.provenance
      ? [h("code", {}, row.provenance.source), h("span", {}, `${row.provenance.reason} · ${row.provenance.evidence}`)]
      : [];

const pieceRow = (app: App, row: Row) =>
  h(
    "div",
    { class: "piece-row" },
    h("span", { class: "piece-name" }, h("code", {}, row.label), marks(app, row.marks, row)),
    h("span", { class: "num" }, app.num(row.tokens)),
    h("span", { class: "piece-why" }, why(app, row)),
  );

// A group the reader opened or closed stays so across renders: `toggled` holds the ones off their default.
const fold = (key: string, folded: boolean, view: TableView, summary: Node[], body: Node[]) =>
  h(
    "details",
    {
      class: "group-fold",
      open: view.mark !== undefined || folded === view.toggled.has(key),
      ontoggle: (event) => {
        if (view.mark !== undefined) return;
        if ((event.target as HTMLDetailsElement).open === folded) view.toggled.add(key);
        else view.toggled.delete(key);
      },
    },
    h("summary", { class: "piece-row group-summary" }, summary),
    body,
  );

// The loadout by component: what got in, how many tokens, why, and what coverage says. Marks filter the rows.
export const loadoutTable = (
  app: App,
  groups: readonly Group[],
  outside: readonly { path: string; marks: Mark[] }[],
  harness: string,
  view: TableView,
  rerender: () => void,
) => {
  const { t } = app;
  const count = (mark: Mark) =>
    groups.reduce((sum, group) => sum + withMark(group.rows, mark).length, 0) + withMark(outside, mark).length;
  const available = MARKS.filter((mark) => count(mark) > 0);
  const shown = groups
    .map((group) => ({ ...group, rows: withMark(group.rows, view.mark) }))
    .filter((g) => g.rows.length);
  const away = withMark(outside, view.mark);
  return h(
    "div",
    { class: "card" },
    available.length > 0 &&
      h(
        "div",
        { class: "filter-row" },
        [undefined, ...available].map((mark) =>
          h(
            "button",
            {
              class: mark === view.mark ? "chip on" : "chip",
              onclick: () => {
                view.mark = mark;
                rerender();
              },
            },
            mark ? `${t(`html.mark.${mark}`)} · ${app.num(count(mark))}` : t("html.all"),
          ),
        ),
      ),
    h(
      "div",
      { class: "piece-row piece-head" },
      h("span", {}, t("html.piece")),
      h("span", { class: "num" }, t("html.tokensHead")),
      h("span", {}, t("html.provenance")),
    ),
    shown.map((group) => {
      const key = `${harness}:${group.component}`;
      return fold(
        key,
        FOLDED.has(group.component),
        view,
        [
          h(
            "span",
            { class: "group-label" },
            h("span", { class: "swatch", style: `background:${colorOf(group.component)}` }),
            h("span", { class: "group-name" }, t(`html.component.${group.component}`)),
            h("span", { class: "muted" }, app.num(group.rows.length)),
          ),
          h("span", { class: "num group-tokens" }, app.num(group.tokens)),
          h("span", {}),
        ],
        group.rows.map((row) => pieceRow(app, row)),
      );
    }),
    away.length > 0 &&
      fold(
        `${harness}:outside`,
        true,
        view,
        [
          h(
            "span",
            { class: "group-label" },
            h("span", { class: "group-name" }, t("html.outside")),
            h("span", { class: "muted" }, app.num(away.length)),
          ),
        ],
        away.map((one) =>
          h(
            "div",
            { class: "piece-row" },
            h("span", { class: "piece-name" }, h("code", {}, one.path), marks(app, one.marks)),
          ),
        ),
      ),
  );
};
