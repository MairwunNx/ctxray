import { type Line, type Span, span, type View, widthOf } from "#shared/render/index.ts";
import type { CellResult } from "../lib/run.ts";
import { headingOf, LAYER_WORDS, nameOf, shown, type Words } from "./words.ts";

type Row = { heading: string; fixture: string | undefined; badge: string; name: string; cells: CellResult[] };

const reasonOf = (cell: CellResult, { t }: Words) => {
  if (cell.reason === "unsupported" && cell.missing?.some((item) => item.startsWith("experimental:")))
    return t("test.experimental", { harness: cell.harness });
  if (cell.reason === "unsupported") return t("test.unsupported", { missing: (cell.missing ?? []).join(", ") });
  if (cell.reason === "filtered") return t("test.filtered");
  if (cell.reason === "backend") return t("test.needsBackend");
  if (cell.reason === "budget") return t("test.budget");
  if (cell.reason === "unavailable" && cell.missing?.length)
    return t("test.notInstalled", { binary: cell.missing.join(", "), harness: cell.harness });
  return t("test.unavailable", { layer: cell.layer });
};

// The status of one cell after its harness: a mark and what follows it.
const statusSpans = (cell: CellResult, words: Words): Span[] => {
  const { t } = words;
  const [stat] = cell.stats ?? [];
  const rate = stat ? [span(` ${stat.rate.toFixed(2)} [${stat.low.toFixed(2)}–${stat.high.toFixed(2)}]`)] : [];
  const warnings = [
    ...rate,
    ...(cell.tokens !== undefined
      ? [span(` ${t(cell.exact ? "test.exactTokens" : "test.tokens", { count: cell.tokens })}`, "muted")]
      : []),
    ...(cell.warnings ? [span(` ${t("test.warnings", { count: cell.warnings })}`, "warning")] : []),
  ];
  switch (cell.status) {
    case "passed":
      return [span("✓", "success"), ...warnings];
    case "failed":
      return [span("✗", "failure"), ...warnings];
    case "flaky":
      return [span(`✓ ${t("test.flaky")}`, "warning")];
    case "inconclusive":
      return [span(`~ ${t("test.inconclusive")}`, "warning"), ...rate];
    case "skipped":
      return [span(`○ ${reasonOf(cell, words)}`, "muted")];
  }
};

// A line per harness, and one line for the harnesses of a row that end the same: a bare pass, or a skip for one
// reason. All of them read “every harness”, some of them are listed by name.
type Entry = { label: string; status: Span[] };

const entriesOf = (row: Row, everyone: number, words: Words): Entry[] => {
  const groups = new Map<string, { harnesses: string[]; status: Span[] }>();
  row.cells.forEach((cell, index) => {
    const status = statusSpans(cell, words);
    const text = status.map((part) => part.text).join("");
    const shared = cell.status === "skipped" || (cell.status === "passed" && text === "✓");
    const key = shared ? text : `${index}\0${text}`;
    const group = groups.get(key) ?? { harnesses: [], status };
    group.harnesses.push(cell.harness);
    groups.set(key, group);
  });
  return [...groups.values()].map(({ harnesses, status }) => ({
    label: harnesses.length > 1 && harnesses.length === everyone ? words.t("test.everyHarness") : harnesses.join(", "),
    status,
  }));
};

// Rows in the order tests registered, a harness per cell: a `.each` test is one row per item.
const rowsOf = (results: readonly CellResult[], words: Words): Row[] => {
  const rows = new Map<string, Row>();
  for (const cell of results) {
    const id = `${cell.file ?? ""}\0${cell.key}`;
    const row = rows.get(id) ?? {
      heading: headingOf(cell, words),
      fixture: cell.fixture === undefined ? undefined : shown(words.cwd, cell.fixture),
      badge: `${cell.layer} ${LAYER_WORDS[cell.layer]}`,
      name: nameOf(cell, words),
      cells: [],
    };
    row.cells.push(cell);
    rows.set(id, row);
  }
  // A row --layer or --filter left out entirely says nothing.
  return [...rows.values()].filter((row) => row.cells.some((cell) => cell.reason !== "filtered"));
};

// A tree: the group, its tests, and the harnesses under each test. The branches are muted, so the eye
// lands on the names and the marks.
const BADGE_GAP = 3;

export const matrixView = (results: readonly CellResult[], words: Words): View => {
  const rows = rowsOf(results, words);
  const everyone = new Set(results.map((cell) => cell.harness)).size;
  const entries = rows.map((row) => entriesOf(row, everyone, words));
  const badgeWidth = Math.max(0, ...rows.map((row) => widthOf(row.badge)));
  // The marks line up across the matrix. A list of names runs past the column and doesn't widen it.
  const single = entries.flat().filter((entry) => !entry.label.includes(", "));
  const nameWidth = Math.max(0, ...single.map((entry) => widthOf(entry.label)));
  const view: Line[] = [];
  rows.forEach((row, index) => {
    const first = index === 0 || rows[index - 1]?.heading !== row.heading;
    const last = rows[index + 1]?.heading !== row.heading;
    if (first) {
      if (index > 0) view.push([]);
      view.push([span(` ${row.heading}`, "strong"), ...(row.fixture ? [span(`  ${row.fixture}`, "muted")] : [])]);
    }
    const badge = row.badge + " ".repeat(badgeWidth - widthOf(row.badge) + BADGE_GAP);
    view.push([span(last ? " └─ " : " ├─ ", "muted"), span(badge, "accent"), span(row.name)]);
    const stem = last ? "    " : " │  ";
    const lines = entries[index] ?? [];
    lines.forEach(({ label, status }, at) => {
      const gap = " ".repeat(Math.max(0, nameWidth - widthOf(label)) + 2);
      const branch = at === lines.length - 1 ? "└─ " : "├─ ";
      view.push([span(`${stem}${branch}`, "muted"), span(`${label}${gap}`), ...status]);
    });
  });
  return view.length > 0 ? [...view, []] : [];
};
