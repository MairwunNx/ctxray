import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { duplicateText } from "./duplicate-text.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const RULE = "---\nalwaysApply: true\n---\nUse bun.\n";

// Cursor CLI 2026.12.04 loaded a `.mdc` linked to another twice on a real run. AGENTS.md linked to CLAUDE.md
// loads once there, and Claude Code reads a linked rule once: no finding.
test.each<[HarnessId, Record<string, string>, Record<string, string>, string[]]>([
  [
    "cursor-cli",
    { ".cursor/rules/a.mdc": RULE },
    { ".cursor/rules/b.mdc": "a.mdc" },
    ["lint.duplicateLink .cursor/rules/b.mdc .cursor/rules/a.mdc"],
  ],
  [
    "cursor-cli",
    { ".cursor/rules/b.mdc": RULE },
    { ".cursor/rules/a.mdc": "b.mdc" },
    ["lint.duplicateLink .cursor/rules/a.mdc .cursor/rules/b.mdc"],
  ],
  [
    "cursor-cli",
    { ".cursor/rules/a.mdc": RULE, ".cursor/rules/b.mdc": RULE },
    {},
    ["lint.duplicateText .cursor/rules/b.mdc .cursor/rules/a.mdc"],
  ],
  ["cursor-cli", { "CLAUDE.md": "Use bun.\n" }, { "AGENTS.md": "CLAUDE.md" }, []],
  ["claude-code", { ".claude/rules/a.md": "Use bun.\n" }, { ".claude/rules/b.md": "a.md" }, []],
])("%s: %p with links %p", async (harness, files, links, expected) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-dup-text-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  for (const [path, target] of Object.entries(links)) symlinkSync(target, join(root, path));
  const project = await openProject(root);
  const inventory = await STATIC_ADAPTERS[harness]?.discover(project);
  if (!inventory) throw new Error(harness);
  const found = await duplicateText(project, inventory);
  expect(found.map(({ key, path, params }) => `${key} ${path} ${params["other"]}`)).toEqual(expected);
});
