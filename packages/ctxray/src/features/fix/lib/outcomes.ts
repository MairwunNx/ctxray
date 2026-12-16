import type { Problem } from "#entities/harness/index.ts";
import { FIXERS, findingId, fixerOf, ruleOf, type Skip, type TaggedEdit } from "#entities/harness/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import { type Item, itemId } from "./findings.ts";
import { remaining, stillFound } from "./verify.ts";

export type Reason = { key: MessageKey; params?: Problem["params"] };

// `fixed`: gone after the fix. `left`: the check has a fix, and it couldn't or mustn't run here. `manual`:
// the check has no fix.
export type Outcome = {
  problem: Problem;
  policy?: string;
  harnesses: HarnessId[];
  status: "fixed" | "left" | "manual";
  reason?: Reason;
};

export type Verdict = {
  after: readonly Item[];
  edits: readonly TaggedEdit[];
  skipped: ReadonlyMap<string, Skip>;
  harmful: ReadonlyMap<string, string[]>; // the fixes taken back, with the files they'd have brought findings to
};

const manualReason = (item: Item): Reason | undefined => {
  if (item.policy) return { key: "fix.manual.policy" };
  const rule = ruleOf(item.problem.key);
  const entry = rule === undefined ? undefined : FIXERS[rule];
  if (entry === undefined) return { key: "fix.manual.meaning" };
  if ("manual" in entry) return { key: `fix.manual.${entry.manual}` };
  return fixerOf(item.problem) ? undefined : { key: "fix.manual.meaning" };
};

const statusOf = (items: readonly Item[], verdict: Verdict, left: ReadonlyMap<string, number>) => {
  const first = items[0] as Item;
  const manual = manualReason(first);
  if (manual) return { status: "manual" as const, reason: manual };
  const id = findingId(first.problem);
  const harm = verdict.harmful.get(id);
  // "." stands for a finding of no one file: the project as a whole.
  const paths = harm?.filter((path) => path !== ".") ?? [];
  if (harm && paths.length === 0)
    return { status: "left" as const, reason: { key: "fix.newFindingsAnywhere" as const } };
  if (harm) return { status: "left" as const, reason: { key: "fix.newFindings" as const, params: { paths } } };
  const skip = verdict.skipped.get(id);
  if (skip)
    return { status: "left" as const, reason: { key: skip.skip, ...(skip.params ? { params: skip.params } : {}) } };
  const still = items.some((item) => stillFound(item, left, verdict.edits));
  return still ? { status: "left" as const, reason: { key: "fix.stillThere" as const } } : { status: "fixed" as const };
};

// Each finding of the project once, with the harnesses that report it and what became of it.
export const outcomesOf = (items: readonly Item[], verdict: Verdict): Outcome[] => {
  const groups = new Map<string, Item[]>();
  for (const item of items) groups.set(itemId(item), [...(groups.get(itemId(item)) ?? []), item]);
  const left = remaining(verdict.after);
  return [...groups.values()].map((group) => {
    const { problem, policy } = group[0] as Item;
    return {
      problem,
      ...(policy ? { policy } : {}),
      harnesses: [...new Set(group.map((item) => item.harness))],
      ...statusOf(group, verdict, left),
    };
  });
};
