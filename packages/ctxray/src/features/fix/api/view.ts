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

// Policies a harness breaks once the fixes give it the files the others read: the fixes stay.
const brokenView = (result: FixReport, t: Translate): View =>
  result.broken.length === 0
    ? []
    : [
        ...result.broken.map(({ policy, harness }) => [
          span("   "),
          MARKS.warning,
          span(t("fix.breaksPolicy", { harness: PROFILES[harness].title, id: policy })),
        ]),
        [],
      ];

const tokens = (count: number) => Math.round(count); // the catalog formats numbers for the language
const dollars = (usd: number) => (usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2));

// What the model did, or with --dry-run, the prompt it would get and a rough cost.
const aiView = (result: FixReport, dryRun: boolean, t: Translate, redact: Redact): View => {
  const { ai } = result;
  if (!ai) return [];
  if (dryRun) {
    const { estimate } = ai;
    const limit = estimate?.budget;
    const budget =
      limit?.usd !== undefined
        ? `$${dollars(limit.usd)}`
        : limit?.tokens !== undefined
          ? tokens(limit.tokens)
          : t("fix.ai.noBudget");
    const usd = estimate?.usd
      ? t("fix.ai.estimateUsd", { low: dollars(estimate.usd[0]), high: dollars(estimate.usd[1]) })
      : "";
    return [
      [span(` ${t("fix.ai.prompt")}`, "strong")],
      ...(ai.prompt ?? "").split("\n").map((line) => [span(`   ${redact(line)}`, "muted")]),
      [],
      ...(estimate
        ? [
            [
              span(
                ` ${t("fix.ai.estimate", { low: tokens(estimate.tokens[0]), high: tokens(estimate.tokens[1]), usd, budget })}`,
                "muted",
              ),
            ],
          ]
        : []),
      [],
    ];
  }
  const rounds = t("fix.ai.rounds", { count: ai.rounds ?? 0 });
  const mock = ai.backend === "mock" ? t("fix.ai.mock") : "";
  const head = t("fix.ai.ran", {
    harness: PROFILES[ai.harness].title,
    model: ai.model,
    mock,
    rounds,
    tokens: tokens(ai.tokens ?? 0),
  });
  const stopped =
    ai.stopped === "budget" || ai.stopped === "rounds" || ai.stopped === "failed"
      ? [t(`fix.ai.stopped.${ai.stopped}`)]
      : [];
  return [
    [span(` ${head}`, "muted")],
    ...(ai.usd === undefined ? [] : [[span(` ${t("fix.ai.cost", { usd: dollars(ai.usd) })}`, "muted")]]),
    ...stopped.map((line) => [span(` ${line}`, ai.stopped === "failed" ? "failure" : "warning")]),
    ...(result.failure ?? "")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => [span(`   ${redact(line)}`, "muted")]),
    [],
  ];
};

export const fixView = (result: FixReport, dryRun: boolean, t: Translate, message: Message, redact: Redact): View => {
  const by = (status: Outcome["status"]) => result.outcomes.filter((outcome) => outcome.status === status);
  if (result.outcomes.length === 0 && !result.ai) return [[span(` ${t("fix.nothing")}`, "success")]];
  const notLeft = result.outcomes.filter((outcome) => outcome.status !== "fixed").map((outcome) => outcome.problem);
  const docs = ruleDocsView(notLeft, t, " ");
  const footer = dryRun
    ? [t("fix.dryRun")]
    : result.written
      ? [t("fix.written", { count: result.changed.length }), t(result.ai ? "fix.ai.verified" : "fix.verified")]
      : [];
  return [
    [],
    ...group(t(dryRun ? "fix.wouldFix" : "fix.fixed"), by("fixed"), t, message, redact),
    ...group(t("fix.left"), by("left"), t, message, redact),
    ...group(t("fix.manual"), by("manual"), t, message, redact),
    ...brokenView(result, t),
    ...(dryRun && result.diff !== "" ? [...diffView(result.diff, redact), []] : []),
    ...(docs.length > 0 ? [...docs, []] : []),
    ...aiView(result, dryRun, t, redact),
    ...footer.map((line) => [span(` ${line}`, "muted")]),
  ];
};
