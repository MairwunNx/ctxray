import { DEFAULT_CONFIG } from "#entities/user-config/index.ts";
import { judge, type Threshold } from "#shared/stats/index.ts";
import { contentsOfRun } from "./contents-run.ts";
import { CheckFailure } from "./failure.ts";
import { type Compiled, evaluate, type Verb } from "./match.ts";
import type { Run } from "./runs.ts";
import { currentCell } from "./scope.ts";

const fixed = (value: number) => value.toFixed(2);
const thresholdText = (threshold: Threshold) => ("min" in threshold ? `min ${threshold.min}` : `max ${threshold.max}`);

// L6: counts the runs where the check holds and holds the rate to the threshold. With `.not` it counts the runs
// that broke it. A failure throws at once, an inconclusive rate waits for the test to end, so one unsettled
// check doesn't hide a failed one.
export const judgeRuns = (
  runs: readonly Run[],
  verb: Verb,
  compiled: Compiled,
  negated: boolean,
  threshold: Threshold | undefined,
) => {
  const scope = currentCell();
  const { min, max } = scope.activate ?? DEFAULT_CONFIG.activate;
  const settled = threshold ?? (negated ? { max } : { min });
  const counted = runs.filter((run) => run.error === undefined);
  const hits = counted.filter((run) => {
    const outcome = evaluate(compiled, contentsOfRun(run, scope), verb);
    return negated ? outcome.any : outcome.all;
  });
  const judged = judge(hits.length, counted.length, settled);
  const subject = `${negated ? "not " : ""}${verb}(${compiled.label})`;
  scope.stats.push({ ...judged, subject, threshold: settled });
  if (judged.verdict !== "failed") return;
  throw new CheckFailure(
    "activate.failed",
    { subject, rate: fixed(judged.rate), low: fixed(judged.low), high: fixed(judged.high) },
    [
      { label: "activate.runs", value: `${judged.successes} / ${judged.samples}` },
      { label: "activate.threshold", value: thresholdText(settled) },
    ],
  );
};
