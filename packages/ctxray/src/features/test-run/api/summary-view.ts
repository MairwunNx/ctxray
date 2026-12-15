import { lostToolsOf } from "#entities/report/index.ts";
import type { Layer, TestStatus } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import { columns, type Span, span, type View, widthOf } from "#shared/render/index.ts";
import type { BaseDiff } from "../lib/base.ts";
import { LAYERS } from "../lib/selection.ts";
import type { Written } from "../lib/write-reports.ts";
import type { TestRunResult } from "../test-run.action.ts";
import { LAYER_WORDS, type Words } from "./words.ts";

const COUNTS: [TestStatus, MessageKey, Span["tone"]][] = [
  ["passed", "test.passed", "success"],
  ["failed", "test.failed", "failure"],
  ["flaky", "test.flakies", "warning"],
  ["inconclusive", "test.inconclusives", "warning"],
  ["skipped", "test.skipped", "muted"],
];

const passes = (status: TestStatus) => status === "passed" || status === "flaky";

// A line per layer, in one shape: `L4 assemble  ✗ 13/17 passed · 2 failed · 2 skipped`. The totals count every cell
// the run kept, so the layers add up to the Total line.
const layerLines = (result: TestRunResult, { t }: Words): View => {
  const layers = LAYERS.flatMap((layer: Layer) => {
    const cells = result.results.filter((cell) => cell.layer === layer && cell.reason !== "filtered");
    if (cells.length === 0) return [];
    const count = (status: TestStatus) => cells.filter((cell) => cell.status === status).length;
    const passed = cells.filter((cell) => passes(cell.status)).length;
    const ran = cells.length - count("skipped");
    // Statistics that can't tell yet aren't a failure.
    const [mark, tone]: [string, Span["tone"]] =
      ran === 0
        ? ["○", "muted"]
        : count("failed") > 0
          ? ["✗", "failure"]
          : passed < ran
            ? ["~", "warning"]
            : ["✓", "success"];
    const rest = COUNTS.filter(([status]) => status !== "passed" && count(status) > 0).map(([status, key]) =>
      t(key, { count: count(status) }),
    );
    const head = [
      span(`${layer} ${LAYER_WORDS[layer]}`, "accent"),
      span(`${mark} ${t("test.layerPassed", { passed, total: cells.length })}`, tone),
    ];
    return [{ head, rest: rest.map((part) => span(` · ${part}`, "muted")) }];
  });
  return columns(layers.map((layer) => layer.head)).map((line, index) => [...line, ...(layers[index]?.rest ?? [])]);
};

const totalSpans = (result: TestRunResult, { t }: Words): Span[] => {
  const kept = result.results.filter((cell) => cell.reason !== "filtered");
  const counts = COUNTS.flatMap(([status, key, tone]) => {
    const count = kept.filter((cell) => cell.status === status).length;
    return count === 0 ? [] : [span(t(key, { count }), tone)];
  });
  // A file that didn't load has no cells: its count stands apart from the tests'.
  const broken =
    result.broken.length > 0 ? [span(t("test.brokenFiles", { count: result.broken.length }), "failure")] : [];
  const filtered = result.results.length - kept.length;
  const parts = [
    ...counts,
    ...broken,
    ...(filtered > 0 ? [span(t("test.filteredOut", { count: filtered }), "muted")] : []),
  ];
  // Under a second reads in milliseconds: “0 s” would say nothing.
  const ms = Math.round(result.duration);
  const time = ms < 1000 ? t("test.ms", { ms }) : t("test.seconds", { seconds: Math.round(ms / 100) / 10 });
  return [
    ...parts.flatMap((part, index) => (index === 0 ? [part] : [span(" · ", "muted"), part])),
    span(`  ·  ${time}`, "muted"),
  ];
};

const notes = (result: TestRunResult, words: Words, version: string): string[] => {
  const { t } = words;
  const missing = result.results.some(
    (cell) => cell.failure?.kind === "check" && cell.failure.key === "snapshot.missing",
  );
  return [
    ...(result.files.length === 0 ? [t("test.noFiles")] : []),
    ...(result.installed === undefined ? [] : [t("test.skew", { installed: result.installed, version })]),
    ...(missing ? [t("test.updateHint")] : []),
    ...(result.cassettes > 0 ? [t("test.cassettes", { count: result.cassettes })] : []),
    ...(result.unrecorded > 0 ? [t("test.unrecorded", { count: result.unrecorded })] : []),
    ...(result.unchecked > 0 ? [t("test.unchecked", { count: result.unchecked })] : []),
  ];
};

// MCP tools a harness sent another server's tool in place of: the model never gets them.
const lostLines = (result: TestRunResult, { t }: Words): string[] => {
  const starts = new Map(
    result.results.flatMap((cell) => {
      const start = cell.check === "context" ? cell.sessions?.[0]?.start : undefined;
      return start ? [[cell.harness, start] as const] : [];
    }),
  );
  return [...starts].flatMap(([harness, start]) =>
    lostToolsOf(start).map(({ tool, by }) => `${harness}: ${t("mcp.lost", { tool, by })}`),
  );
};

// Labels in one column, like “Layers” and “Total”, and the lines each says after them.
const labelled = (rows: readonly [string, View][]): View => {
  const width = Math.max(...rows.map(([label]) => widthOf(label)));
  return rows.flatMap(([label, lines]) =>
    lines.map((line, index) => {
      const shown = index === 0 ? label : "";
      return [span(` ${shown}${" ".repeat(width - widthOf(shown) + 3)}`, "strong"), ...line];
    }),
  );
};

// What the real model cost: dollars for the models with a price, tokens for all of them.
const spendSpans = (result: TestRunResult, { t }: Words): Span[] => {
  if (!result.spend) return [];
  const { usage, cost, unpriced } = result.spend;
  const tokens = usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
  return [
    span(t("test.dollars", { amount: cost.toFixed(2) })),
    span(` · ${t("test.modelTokens", { count: tokens })}`, "muted"),
    ...(unpriced.length > 0 ? [span(` · ${t("test.unpriced", { models: unpriced.join(", ") })}`, "warning")] : []),
  ];
};

// --base: the tokens of files each harness reads, against the base revision.
const baseSpans = (base: BaseDiff, { t }: Words): Span[] => [
  span(`${base.ref}  `, "muted"),
  ...base.diffs.flatMap(({ harness, diff }, index) => {
    const delta = diff.total.after - diff.total.before;
    const shown = delta === 0 ? "±0" : delta > 0 ? `+${delta}` : String(delta);
    return [
      ...(index > 0 ? [span("   ")] : []),
      span(`${harness} `),
      span(t("test.baseDelta", { delta: shown, changes: diff.changes.length }), delta > 0 ? "warning" : "muted"),
    ];
  }),
];

export const summaryView = (result: TestRunResult, words: Words, version: string, reports?: Written): View => {
  const { t } = words;
  const { written, updated } = result.snapshots;
  const snapshots = [
    ...(written > 0 ? [t("test.written", { count: written })] : []),
    ...(updated > 0 ? [t("test.updated", { count: updated })] : []),
  ];
  const layers = layerLines(result, words);
  const one = (label: string, spans: Span[]): [string, View][] => [[label, [spans]]];
  const rows: [string, View][] = [
    ...(layers.length > 0 ? [[t("test.layers"), layers] as [string, View]] : []),
    ...one(t("test.total"), totalSpans(result, words)),
    ...(result.spend ? one(t("test.cost"), spendSpans(result, words)) : []),
    ...(result.base ? one(t("test.base"), baseSpans(result.base, words)) : []),
    ...(result.baseline
      ? one(t("test.baseline"), [
          span(t("test.baselineKnown", { count: result.baseline.known, file: result.baseline.file }), "muted"),
        ])
      : []),
    ...(reports && reports.files.length > 0
      ? one(t("test.report"), [span(reports.html ?? reports.dir, "accent")])
      : []),
    ...(snapshots.length > 0 ? one(t("test.snapshots"), [span(snapshots.join(" · "))]) : []),
  ];
  return [
    ...labelled(rows),
    ...lostLines(result, words).map((line) => [span(` ${line}`, "warning")]),
    ...notes(result, words, version).map((note) => [span(` ${note}`, "muted")]),
  ];
};
