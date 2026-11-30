import { findingId, ruleOf, ruleUrl } from "#entities/harness/index.ts";
import type { AutofixSettings } from "#entities/user-config/index.ts";
import type { LintRule } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { Item } from "../findings.ts";
import { AI_RULES } from "./hints.ts";
import type { Target } from "./prompt.ts";

const SECRETS: readonly LintRule[] = ["secret", "personal-data"];
const RANK = { error: 0, warning: 1, info: 2 } as const;

export type Selection = {
  targets: Target[];
  ids: Map<string, string>; // a finding's id, from findingId(), by its F-number
  items: Map<string, Item>; // each target's finding, by its F-number
  over: Set<string>; // findings a model could fix that this run leaves for the next: past maxFindings
  locked: string[]; // files with a secret: the model sees them redacted and may not change them
};

export const aiRulesOf = (settings: AutofixSettings): Set<LintRule> =>
  new Set((settings.rules ?? AI_RULES).filter((rule) => AI_RULES.includes(rule)));

// The findings the model gets this round: its checks only, none of L2, none in a file with a secret, the errors
// first, each once whichever harnesses report it, at most `maxFindings`.
export const selectTargets = (items: readonly Item[], settings: AutofixSettings, english: Translate): Selection => {
  const rules = aiRulesOf(settings);
  const locked = [
    ...new Set(
      items.filter((item) => SECRETS.includes(ruleOf(item.problem.key) as LintRule)).map((i) => i.problem.path),
    ),
  ].sort();
  const unique = new Map<string, Item>();
  for (const item of items) {
    const rule = ruleOf(item.problem.key);
    if (item.policy || rule === undefined || !rules.has(rule) || locked.includes(item.problem.path)) continue;
    unique.set(findingId(item.problem), unique.get(findingId(item.problem)) ?? item);
  }
  const sorted = [...unique.values()].sort(
    (a, b) =>
      RANK[a.problem.severity] - RANK[b.problem.severity] ||
      a.problem.path.localeCompare(b.problem.path) ||
      (a.problem.line ?? 0) - (b.problem.line ?? 0),
  );
  const chosen = sorted.slice(0, settings.maxFindings);
  const ids = new Map<string, string>();
  const byId = new Map<string, Item>();
  const targets = chosen.map((item, index): Target => {
    const { problem } = item;
    const id = `F${index + 1}`;
    const rule = ruleOf(problem.key) as LintRule;
    ids.set(id, findingId(problem));
    byId.set(id, item);
    return {
      id,
      rule,
      severity: problem.severity,
      path: problem.path,
      line: problem.line,
      message: english(problem.key, problem.params),
      url: ruleUrl(rule, english),
    };
  });
  return {
    targets,
    ids,
    items: byId,
    over: new Set(sorted.slice(settings.maxFindings).map((item) => findingId(item.problem))),
    locked,
  };
};
