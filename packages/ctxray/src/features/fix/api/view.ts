import { PROFILES, type Problem, ruleDocsView, ruleOf } from "#entities/harness/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import { type Line, type Span, span, type View } from "#shared/render/index.ts";
import type { FixReport } from "../fix.action.ts";
import type { Outcome } from "../lib/outcomes.ts";

export type Message = (problem: Problem) => string;
type Redact = (text: string) => string;

const MARKS = {
  fixed: span("✓ ", "success"),
  error: span("✗ ", "failure"),
  warning: span("⚠ ", "warning"),
  info: span("ℹ ", "muted"),
} as const;

const place = (outcome: Outcome, t: Translate) => {
  const { problem, policy } = outcome;
  if (policy) return t("fix.policy", { id: policy });
  return problem.line === undefined ? problem.path : `${problem.path}:${problem.line}`;
};

const outcomeLines = (outcome: Outcome, t: Translate, message: Message, redact: Redact): Line[] => {
  const rule = ruleOf(outcome.problem.key);
  const harnesses = outcome.harnesses.map((id) => PROFILES[id].title).join(", ");
  const head: Span[] = [
    span("   "),
    outcome.status === "fixed" ? MARKS.fixed : MARKS[outcome.problem.severity],
    span(place(outcome, t), "accent"),
    span(`  ${message(outcome.problem)}`),
    span(`  ${rule ?? ""}`, "muted"),
    span(outcome.policy ? "" : ` · ${harnesses}`, "muted"),
  ];
  const { reason } = outcome;
  return reason ? [head, [span(`       ${redact(t(reason.key, reason.params ?? {}))}`, "muted")]] : [head];
};

const group = (title: string, outcomes: readonly Outcome[], t: Translate, message: Message, redact: Redact): View =>
  outcomes.length === 0
    ? []
    : [
        [span(` ${title} (${outcomes.length})`, "strong")],
        ...outcomes.flatMap((one) => outcomeLines(one, t, message, redact)),
        [],
      ];

const TONES: [RegExp, Span["tone"]][] = [
  [/^(diff --git|index |rename |similarity |old mode|new mode)/, "muted"],
  [/^(\+\+\+|---) /, "strong"],
  [/^@@/, "accent"],
  [/^\+/, "success"],
  [/^-/, "failure"],
];

// The patch, line by line, through the same redaction as every other output.
const diffView = (diff: string, redact: Redact): View =>
  diff
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => [span(redact(line), TONES.find(([pattern]) => pattern.test(line))?.[1] ?? "plain")]);

export const fixView = (result: FixReport, dryRun: boolean, t: Translate, message: Message, redact: Redact): View => {
  const by = (status: Outcome["status"]) => result.outcomes.filter((outcome) => outcome.status === status);
  if (result.outcomes.length === 0) return [[span(` ${t("fix.nothing")}`, "success")]];
  const notLeft = result.outcomes.filter((outcome) => outcome.status !== "fixed").map((outcome) => outcome.problem);
  const docs = ruleDocsView(notLeft, t, " ");
  const footer = dryRun
    ? [t("fix.dryRun")]
    : result.written
      ? [t("fix.written", { count: result.changed.length }), t("fix.verified")]
      : [];
  return [
    [],
    ...group(t(dryRun ? "fix.wouldFix" : "fix.fixed"), by("fixed"), t, message, redact),
    ...group(t("fix.left"), by("left"), t, message, redact),
    ...group(t("fix.manual"), by("manual"), t, message, redact),
    ...(dryRun && result.diff !== "" ? [...diffView(result.diff, redact), []] : []),
    ...(docs.length > 0 ? [...docs, []] : []),
    ...footer.map((line) => [span(` ${line}`, "muted")]),
  ];
};
