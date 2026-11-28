import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { unknownFields } from "./unknown-field.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const findings = async (harness: HarnessId, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-fields-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  const found = await unknownFields(project, await adapter.discover(project));
  return found.map(({ path, line, params }) => `${path}:${line} ${params["field"]} → ${params["suggestion"]}`);
};

const SKILL = "---\nname: deploy\ndescription: Deploy the app\nallowed_tools: Bash\ntags: ops\n---\nRun it.\n";

test.each<[HarnessId, string]>([
  ["claude-code", ".claude/skills/deploy/SKILL.md"],
  ["codex", ".agents/skills/deploy/SKILL.md"],
  ["gemini-cli", ".gemini/skills/deploy/SKILL.md"],
  ["opencode", ".opencode/skills/deploy/SKILL.md"],
  ["cursor-cli", ".cursor/skills/deploy/SKILL.md"],
])("%s: a typo in a skill's field gets the field it meant", async (harness, path) => {
  expect(await findings(harness, { [path]: SKILL })).toEqual([`${path}:4 allowed_tools → allowed-tools`]);
});

test.each<[HarnessId, string, string, string]>([
  [
    "cursor-cli",
    ".cursor/rules/ts.mdc",
    "---\nglob: *.ts\nalwaysapply: false\n---\nUse strict mode.\n",
    "2 glob → globs,3 alwaysapply → alwaysApply",
  ],
  ["claude-code", ".claude/commands/ship.md", "---\ndesciption: Ship it\n---\nShip.\n", "2 desciption → description"],
  [
    "opencode",
    ".opencode/command/ship.md",
    "---\ndescription: Ship\nsubtasks: true\n---\nShip.\n",
    "3 subtasks → subtask",
  ],
  ["gemini-cli", ".gemini/commands/ship.toml", 'promt = "Ship it"\ndescription = "Ship"\n', "1 promt → prompt"],
])("%s: %s", async (harness, path, text, expected) => {
  const found = await findings(harness, { [path]: text });
  expect(found.map((line) => line.replace(`${path}:`, "")).join(",")).toBe(expected);
});

test.each<[HarnessId, string, string]>([
  ["cursor-cli", "Cursor reads no frontmatter from a command", ".cursor/commands/ship.md"],
  ["claude-code", "rule-field covers a Claude Code rule", ".claude/rules/style.md"],
])("%s: %s", async (harness, _, path) => {
  expect(await findings(harness, { [path]: "---\ndesciption: x\npath: src\n---\nText.\n" })).toEqual([]);
});
