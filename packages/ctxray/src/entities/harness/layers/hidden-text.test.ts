import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { hiddenText } from "./hidden-text.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const findings = async (harness: HarnessId, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-hidden-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  const found = await hiddenText(project, await adapter.discover(project));
  return found.map(({ key, severity, path, line }) => `${severity} ${key} ${path}:${line}`);
};

const RULE = "# Rules\n\nUse Kotlin.\u{202E}\n";
const SKILL = "---\nname: deploy\ndescription: Deploy\u{200B} the app\n---\nRun it.\n";

test.each<[HarnessId, string, string]>([
  ["claude-code", "CLAUDE.md", RULE],
  ["claude-code", ".claude/rules/style.md", RULE],
  ["codex", "AGENTS.md", RULE],
  ["gemini-cli", "GEMINI.md", RULE],
  ["opencode", "AGENTS.md", RULE],
  ["cursor-cli", ".cursor/rules/style.mdc", `---\nalwaysApply: true\n---\n${RULE}`],
])("%s reads %s, so a bidi control there is an error", async (harness, path, text) => {
  const line = text.split("\n").findIndex((one) => one.includes("\u{202E}")) + 1;
  expect(await findings(harness, { [path]: text })).toEqual([`error lint.hiddenBidi ${path}:${line}`]);
});

test.each<[HarnessId, string]>([
  ["claude-code", ".claude/skills/deploy/SKILL.md"],
  ["codex", ".agents/skills/deploy/SKILL.md"],
  ["opencode", ".opencode/skills/deploy/SKILL.md"],
])("%s: a zero-width space in a skill's description warns", async (harness, path) => {
  expect(await findings(harness, { [path]: SKILL })).toEqual([`warning lint.hiddenText ${path}:3`]);
});

test("a file the harness doesn't read stays out", async () => {
  expect(await findings("codex", { "CLAUDE.md": RULE, "docs/notes.md": RULE })).toEqual([]);
});
