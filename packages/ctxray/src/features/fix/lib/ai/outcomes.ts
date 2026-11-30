import { findingId, ruleOf } from "#entities/harness/index.ts";
import type { LintRule } from "#shared/contract/index.ts";
import type { Item } from "../findings.ts";
import type { Outcome, Reason } from "../outcomes.ts";
import { remaining, stillFound } from "../verify.ts";
import type { RoundsResult } from "./rounds.ts";

const reasonOf = (id: string, path: string, rounds: RoundsResult): Reason => {
  if (rounds.locked.includes(path)) return { key: "fix.ai.locked" };
  const left = rounds.left.get(id);
  if (left?.key === "harm") return { key: "fix.newFindings", params: { paths: left.paths } };
  if (left?.key === "said") return { key: "fix.ai.said", params: { text: left.text } };
  if (left?.key === "still") return { key: "fix.stillThere" };
  if (rounds.stopped === "budget") return { key: "fix.ai.budget" };
  if (rounds.stopped === "failed") return { key: "fix.ai.failed" };
  return { key: "fix.ai.notTried" };
};

// The findings a model may fix get their status from the check after its rounds: gone, or left with the reason.
export const withModel = (
  outcomes: readonly Outcome[],
  items: readonly Item[],
  after: readonly Item[],
  rules: ReadonlySet<LintRule>,
  rounds: RoundsResult,
): Outcome[] => {
  const left = remaining(after);
  return outcomes.map((outcome) => {
    const rule = ruleOf(outcome.problem.key);
    if (outcome.policy || rule === undefined || !rules.has(rule)) return outcome;
    const id = findingId(outcome.problem);
    const group = items.filter((item) => !item.policy && findingId(item.problem) === id);
    const { reason: _, ...rest } = outcome;
    if (!group.some((item) => stillFound(item, left, []))) return { ...rest, status: "fixed" };
    return { ...rest, status: "left", reason: reasonOf(id, outcome.problem.path, rounds) };
  });
};

// With --dry-run, the findings the model would get say so.
export const plannedForModel = (outcomes: readonly Outcome[], ids: ReadonlySet<string>): Outcome[] =>
  outcomes.map((outcome) =>
    ids.has(findingId(outcome.problem)) ? { ...outcome, status: "left", reason: { key: "fix.ai.planned" } } : outcome,
  );
