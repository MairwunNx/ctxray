import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "./adapters.ts";
import { openProject } from "./project.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const names = async (harness: HarnessId, paths: string[]) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-commands-"));
  roots.push(root);
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), path.endsWith(".toml") ? 'prompt = "x"\n' : "Do it.\n");
  }
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  return (await adapter.discover(await openProject(root))).commands.map((command) => command.name).sort();
};

// Each harness names a command in a subfolder its own way, and Cursor CLI skips subfolders.
test.each<[HarnessId, string[], string[]]>([
  [
    "claude-code",
    [".claude/commands/ship.md", ".claude/commands/opsx/update.md", ".claude/commands/a/b/c.md"],
    ["a:b:c", "opsx:update", "ship"],
  ],
  ["cursor-cli", [".cursor/commands/ship.md", ".cursor/commands/git/commit.md"], ["ship"]],
  ["gemini-cli", [".gemini/commands/ship.toml", ".gemini/commands/git/commit.toml"], ["git:commit", "ship"]],
])("%s", async (harness, paths, expected) => {
  expect(await names(harness, paths)).toEqual(expected);
});
