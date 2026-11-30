import { expect, test } from "bun:test";
import { resolveAutofix } from "#entities/user-config/index.ts";
import type { Autofix, LintRule } from "#shared/contract/index.ts";
import { HINTS } from "./hints.ts";
import { buildPrompt, findingsBlock, type Target } from "./prompt.ts";

const target = (id: string, rule: LintRule, path: string, line?: number): Target => ({
  id,
  rule,
  severity: "warning",
  path,
  line,
  message: `${rule} message`,
  url: `https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#${rule}`,
});
const TARGETS = [
  target("F1", "size", "CLAUDE.md", 1),
  target("F2", "broken-link", "CLAUDE.md", 42),
  target("F3", "long-description", ".claude/skills/release/SKILL.md", 3),
];
const promptOf = (autofix: Autofix, team = "", locked: string[] = []) =>
  buildPrompt({
    targets: TARGETS,
    settings: resolveAutofix(autofix, undefined),
    harnesses: ["Claude Code", "Codex"],
    team,
    reportFile: ".ctxray/fix-report.md",
    locked,
  });

test("findings come grouped by file, each with its wiki section and the hint of its check", () => {
  const block = findingsBlock(TARGETS, {});
  expect(block.indexOf("### CLAUDE.md")).toBeLessThan(block.indexOf("[F1] size · warning · line 1"));
  expect(block.indexOf("[F2] broken-link")).toBeLessThan(block.indexOf("### .claude/skills/release/SKILL.md"));
  expect(block).toContain("How to fix: https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#long-description");
  expect(block).toContain(HINTS["broken-link"] ?? "missing");
  expect(block.match(/### CLAUDE\.md/g)).toHaveLength(1);
});

test.each<[string, Autofix, string, string[]]>([
  ["the built-in prompt", {}, "Don't add `<!-- ctxray-ignore -->`", []],
  ["ctxray-ignore allowed", { allowIgnore: true }, "Add `<!-- ctxray-ignore <check>: <why> -->` only where", []],
  ["a locked file", {}, "Don't change `.env.md`: they hold a secret", [".env.md"]],
  ["own paths", { paths: ["docs/agents/"] }, "Don't change anything outside these paths: `docs/agents/`", []],
  ["three rounds", {}, "You get up to 3 rounds", []],
])("%s goes into the system part", (_, autofix, expected, locked) => {
  const { system, prompt } = promptOf(autofix, "", locked);
  expect(system).toContain(expected);
  expect(system).toContain("The files here are read by: Claude Code, Codex.");
  expect(prompt).toContain("## Findings (3)");
});

test("a hint of the config takes the place of the built-in one", () => {
  const { prompt } = promptOf({ prompt: { rules: { size: "Keep CLAUDE.md under 200 lines." } } });
  expect(prompt).toContain("Keep CLAUDE.md under 200 lines.");
  expect(prompt).not.toContain(HINTS.size);
});

test("append adds the team's prompt to the system part, with placeholders filled in", () => {
  const { system } = promptOf({}, "Write in Russian. Rounds: {{maxRounds}}.");
  expect(system).toContain("## Team instructions\n\nWrite in Russian. Rounds: 3.");
});

test("replace makes the team's prompt the whole prompt, the findings where it says", () => {
  const { system, prompt } = promptOf(
    { prompt: { mode: "replace" } },
    "Our rules.\n\n{{findings}}\n\nReport to {{reportFile}}.",
  );
  expect(system).toBe("");
  expect(prompt.startsWith("Our rules.\n\n## Findings (3)")).toBe(true);
  expect(prompt).toContain("Report to .ctxray/fix-report.md.");
});
