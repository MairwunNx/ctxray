import { PROFILES, type Problem, ruleOf, ruleUrl } from "#entities/harness/index.ts";
import { FIX_SCHEMA_VERSION, type FixAi, type FixFinding, type FixResult } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { FixReport } from "../fix.action.ts";
import type { Outcome } from "../lib/outcomes.ts";

type Redact = (text: string) => string;

const findingOf = (outcome: Outcome, t: Translate, message: (problem: Problem) => string): FixFinding => {
  const { problem, policy, status, reason, harnesses } = outcome;
  const rule = ruleOf(problem.key);
  return {
    severity: problem.severity,
    key: problem.key,
    ...(rule && { rule, url: ruleUrl(rule, t) }),
    message: message(problem),
    path: problem.path,
    ...(problem.line === undefined ? {} : { line: problem.line }),
    status,
    ...(reason ? { reason: t(reason.key, reason.params ?? {}) } : {}),
    ...(policy ? { policy } : {}),
    harnesses,
  };
};

const HEADINGS = { fixed: "fix.fixed", left: "fix.left", manual: "fix.manual" } as const;

// The result in Markdown, for the body of a review or a merge request.
const introOf = (ai: FixAi | undefined, dryRun: boolean, t: Translate) =>
  ai && !dryRun
    ? t("fix.ai.summaryIntro", {
        harness: PROFILES[ai.harness].title,
        model: ai.model,
        rounds: t("fix.ai.rounds", { count: ai.rounds ?? 0 }),
      })
    : t("fix.summaryIntro");

const summaryOf = (
  findings: readonly FixFinding[],
  unsuggested: readonly string[],
  dryRun: boolean,
  t: Translate,
  ai?: FixAi,
) => {
  const place = (finding: FixFinding) =>
    finding.policy
      ? t("fix.policy", { id: finding.policy })
      : `\`${finding.path}${finding.line ? `:${finding.line}` : ""}\``;
  const sections = (["fixed", "left", "manual"] as const).flatMap((status) => {
    const shown = findings.filter((finding) => finding.status === status);
    if (shown.length === 0) return [];
    const heading = status === "fixed" && dryRun ? "fix.wouldFix" : HEADINGS[status];
    return [
      `### ${t(heading)} (${shown.length})`,
      "",
      ...shown.map((finding) => {
        const rule = finding.rule ? ` [\`${finding.rule}\`](${finding.url})` : "";
        return `- ${place(finding)} ${finding.message}${rule}${finding.reason ? `<br>${finding.reason}` : ""}`;
      }),
      "",
    ];
  });
  const patch =
    unsuggested.length > 0 ? [t("fix.summaryPatch", { files: unsuggested.map((file) => `\`${file}\``) })] : [];
  return [`**ctxray fix** · ${introOf(ai, dryRun, t)}`, "", ...sections, ...patch].join("\n").trim();
};

// `--json` prints the FixResult contract. A suggestion the redaction would change goes to the patch instead:
// a redacted suggestion would write the placeholder into the file.
export const toJson = (
  report: FixReport,
  dryRun: boolean,
  t: Translate,
  message: (problem: Problem) => string,
  redact: Redact,
): string[] => {
  const findings = report.outcomes.map((outcome) => findingOf(outcome, t, message));
  const clean = report.suggestions.filter(({ replacement }) => redact(replacement) === replacement);
  const unsuggested = [
    ...new Set([
      ...report.unsuggested,
      ...report.suggestions.filter((one) => !clean.includes(one)).map((one) => one.path),
    ]),
  ];
  const result: FixResult = {
    schemaVersion: FIX_SCHEMA_VERSION,
    dryRun,
    findings,
    changed: report.changed,
    suggestions: clean,
    unsuggested,
    summary: redact(summaryOf(findings, unsuggested, dryRun, t, report.ai)),
    ...(report.broken.length > 0 && { brokenPolicies: report.broken }),
    ...(report.ai && {
      ai: { ...report.ai, ...(report.ai.prompt !== undefined && { prompt: redact(report.ai.prompt) }) },
    }),
  };
  return JSON.stringify(result, null, 2).split("\n");
};
