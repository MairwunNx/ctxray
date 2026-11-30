import type { AutofixSettings } from "#entities/user-config/index.ts";
import type { LintRule } from "#shared/contract/index.ts";
import { HINTS } from "./hints.ts";
import SYSTEM from "./system.md" with { type: "text" };

// One finding as the prompt lists it. `message` and `url` are in English, the model's language.
export type Target = {
  id: string; // F1, F2, …: the model reports by it
  rule: LintRule;
  severity: string;
  path: string;
  line: number | undefined;
  message: string;
  url: string;
};

export type PromptInput = {
  targets: readonly Target[];
  settings: AutofixSettings;
  harnesses: readonly string[]; // the titles of the harnesses the project's config names
  team: string; // the team's own prompt, from `prompt.file` and `prompt.text`
  reportFile: string;
  locked: readonly string[]; // files with a secret, which the model may read redacted and never change
  feedback?: string | undefined; // what ctxray found after the round before
};

export type Prompt = { system: string; prompt: string };

const fill = (template: string, values: Readonly<Record<string, string>>) =>
  template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => values[name] ?? whole);

const code = (paths: readonly string[]) => paths.map((path) => `\`${path}\``).join(", ");

const IGNORE_FORBIDDEN = "Don't add `<!-- ctxray-ignore -->`, raise a limit, or change ctxray's config.";
const IGNORE_ALLOWED =
  "Don't raise a limit or change ctxray's config. Add `<!-- ctxray-ignore <check>: <why> -->` only where a " +
  "finding is a deliberate choice of the team, and say why in it.";

// Grouped by file, so the model reads each file once.
export const findingsBlock = (targets: readonly Target[], hints: Readonly<Partial<Record<LintRule, string>>>) => {
  const files = [...new Set(targets.map((target) => target.path))];
  const sections = files.map((path) => {
    const own = targets.filter((target) => target.path === path);
    const entries = own.map((target) =>
      [
        `[${target.id}] ${target.rule} · ${target.severity}${target.line === undefined ? "" : ` · line ${target.line}`}`,
        target.message,
        `How to fix: ${target.url}`,
        hints[target.rule] ?? HINTS[target.rule] ?? "",
      ]
        .filter((line) => line !== "")
        .join("\n"),
    );
    return [`### ${path || "(the project)"}`, "", entries.join("\n\n")].join("\n");
  });
  return [`## Findings (${targets.length})`, "Grouped by file, so you read each file once.", ...sections].join("\n\n");
};

// The built-in prompt with the team's added, or the team's own in its place. The system part goes where the
// harness takes extra system instructions, the rest as the prompt.
export const buildPrompt = (input: PromptInput): Prompt => {
  const { settings, targets, feedback } = input;
  const findings = [feedback, findingsBlock(targets, settings.prompt.rules)].filter(Boolean).join("\n\n");
  const values = {
    harnesses: input.harnesses.join(", "),
    maxRounds: String(settings.maxRounds),
    ignoreRule: settings.allowIgnore ? IGNORE_ALLOWED : IGNORE_FORBIDDEN,
    paths: code(settings.paths),
    locked:
      input.locked.length > 0
        ? `\n- Don't change ${code(input.locked)}: they hold a secret, which you see redacted.`
        : "",
    reportFile: input.reportFile,
    findings,
  };
  if (settings.prompt.mode === "replace") return { system: "", prompt: fill(input.team, values) };
  const team = input.team.trim() === "" ? "" : `\n## Team instructions\n\n${fill(input.team.trim(), values)}\n`;
  return { system: `${fill(SYSTEM, values).trim()}\n${team}`, prompt: findings };
};

// What ctxray says after a round, before the findings that are left.
export const roundFeedback = (kept: readonly string[], reverted: readonly string[], left: number) =>
  [
    "ctxray checked your changes.",
    "",
    `Kept: ${kept.length > 0 ? kept.join(", ") : "none"}.`,
    ...reverted.map((line) => `Reverted ${line}`),
    "",
    left > 0 ? "Try again on the findings below, or report them as LEFT." : "",
  ]
    .join("\n")
    .trim();
