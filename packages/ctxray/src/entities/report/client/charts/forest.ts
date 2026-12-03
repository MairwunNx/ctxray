import { type Child, h } from "../dom.ts";
import { withTip } from "./tooltip.ts";

export type Interval = {
  group?: Child; // a heading above the rows that share it
  label: Child;
  rate: number;
  low: number;
  high: number;
  threshold: { min: number } | { max: number };
  verdict: "passed" | "failed" | "inconclusive";
  lines: string[];
};

const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

const row = (one: Interval) => {
  const limit = "min" in one.threshold ? one.threshold.min : one.threshold.max;
  const track = h(
    "div",
    { class: "forest-track" },
    h("span", { class: "forest-limit", style: `left:${pct(limit)}` }),
    h("span", {
      class: `forest-bar ${one.verdict}`,
      style: `left:${pct(one.low)};width:${pct(Math.max(0.004, one.high - one.low))}`,
    }),
    h("span", { class: `forest-dot ${one.verdict}`, style: `left:${pct(one.rate)}` }),
  );
  return h(
    "div",
    { class: "forest-row" },
    h("span", { class: "forest-label" }, one.label),
    withTip(track, () => one.lines),
    h(
      "span",
      { class: `forest-value ${one.verdict}` },
      `${one.rate.toFixed(2)} [${one.low.toFixed(2)}–${one.high.toFixed(2)}]`,
    ),
  );
};

// A rate per row with its 95% interval as a bar and the threshold as a tick: a pass needs the whole bar on
// the threshold's side.
export const forest = (rows: readonly Interval[]) =>
  h(
    "div",
    { class: "forest" },
    h(
      "div",
      { class: "forest-row forest-axis" },
      h("span", {}),
      h(
        "div",
        { class: "forest-ticks" },
        [0, 0.25, 0.5, 0.75, 1].map((tick) => h("span", { style: `left:${pct(tick)}` }, String(tick))),
      ),
      h("span", {}),
    ),
    rows.map((one, index) => [
      one.group !== undefined && one.group !== rows[index - 1]?.group && h("div", { class: "forest-group" }, one.group),
      row(one),
    ]),
  );
