import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { builtinCommands } from "./builtin-command.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const findings = async (harness: HarnessId, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-builtin-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  return builtinCommands(await adapter.discover(await openProject(root))).map(
    ({ key, severity, path, params }) => `${severity} ${key} ${path} /${params["name"]} ${params["renamed"]}`,
  );
};

const MD = "---\ndescription: Mine\n---\nDo it.\n";
const SKILL = (name: string) => `---\nname: ${name}\ndescription: Mine\n---\nDo it.\n`;

test.each<[HarnessId, string, string, string]>([
  [
    "claude-code",
    ".claude/commands/help.md",
    MD,
    "warning lint.builtinHidden .claude/commands/help.md /help workspace.help",
  ],
  [
    "claude-code",
    ".claude/commands/cost.md",
    MD,
    "warning lint.builtinHidden .claude/commands/cost.md /cost workspace.cost",
  ],
  [
    "claude-code",
    ".claude/skills/init/SKILL.md",
    SKILL("init"),
    "warning lint.builtinHidden .claude/skills/init/SKILL.md /init init1",
  ],
  [
    "cursor-cli",
    ".cursor/commands/commit.md",
    MD,
    "error lint.builtinWins .cursor/commands/commit.md /commit workspace.commit",
  ],
  [
    "cursor-cli",
    ".cursor/commands/Clear.md",
    MD,
    "error lint.builtinWins .cursor/commands/Clear.md /Clear workspace.Clear",
  ],
  [
    "cursor-cli",
    ".cursor/commands/compact.md",
    MD,
    "error lint.builtinWins .cursor/commands/compact.md /compact workspace.compact",
  ],
  [
    "gemini-cli",
    ".gemini/commands/init.toml",
    'prompt = "x"\n',
    "warning lint.builtinRenamed .gemini/commands/init.toml /init workspace.init",
  ],
  [
    "gemini-cli",
    ".gemini/skills/memory/SKILL.md",
    SKILL("memory"),
    "warning lint.builtinRenamed .gemini/skills/memory/SKILL.md /memory memory1",
  ],
  [
    "gemini-cli",
    ".gemini/commands/exit.toml",
    'prompt = "x"\n',
    "warning lint.builtinHidden .gemini/commands/exit.toml /exit workspace.exit",
  ],
  [
    "opencode",
    ".opencode/command/review.md",
    MD,
    "warning lint.builtinHidden .opencode/command/review.md /review workspace.review",
  ],
  ["opencode", ".opencode/command/new.md", MD, "warning lint.builtinClash .opencode/command/new.md /new workspace.new"],
])("%s: %s", async (harness, path, text, expected) => {
  expect(await findings(harness, { [path]: text })).toEqual([expected]);
});

test.each<[HarnessId, string, string]>([
  ["claude-code", ".claude/commands/deploy.md", MD],
  ["claude-code", ".claude/commands/Help.md", MD],
  ["claude-code", ".claude/commands/review.md", MD],
  ["claude-code", ".claude/commands/opsx/update.md", MD],
  ["cursor-cli", ".cursor/commands/git/commit.md", MD],
  ["cursor-cli", ".cursor/commands/deploy.md", MD],
  ["gemini-cli", ".gemini/commands/git/commit.toml", 'prompt = "x"\n'],
  ["opencode", ".opencode/skills/review/SKILL.md", SKILL("deploy")],
  ["codex", ".agents/skills/review/SKILL.md", SKILL("review")],
])("%s: %s is free", async (harness, path, text) => {
  expect(await findings(harness, { [path]: text })).toEqual([]);
});
