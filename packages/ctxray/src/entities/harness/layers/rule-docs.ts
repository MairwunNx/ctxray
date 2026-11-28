import type { Translate } from "#shared/i18n/index.ts";
import { type Line, span, type View } from "#shared/render/index.ts";
import type { Problem } from "../inventory.ts";
import { ruleOf } from "./lint-config.ts";

// Every check the findings name, once, in the order they first appear.
export const rulesOf = (problems: readonly Problem[]): string[] => [
  ...new Set(problems.flatMap((problem) => ruleOf(problem.key) ?? [])),
];

// The page that explains a check and its fix, like ESLint's and Biome's rule pages, in the reader's language.
export const ruleUrl = (rule: string, t: Translate) => t("lint.docs", { rule });

// The checks under the findings with their pages, so a reader in a terminal or a CI log can follow one.
export const ruleDocsView = (problems: readonly Problem[], t: Translate, indent: string): View => {
  const rules = rulesOf(problems);
  if (rules.length === 0) return [];
  const width = Math.max(...rules.map((rule) => rule.length));
  return [
    [span(`${indent}${t("lint.docsTitle")}`, "muted")],
    ...rules.map((rule): Line => [span(`${indent}  ${rule.padEnd(width)}  `, "muted"), span(ruleUrl(rule, t))]),
  ];
};
