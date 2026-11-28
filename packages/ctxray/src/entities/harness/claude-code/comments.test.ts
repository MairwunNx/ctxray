import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "../project.ts";
import { discoverClaudeCode } from "./discover.ts";
import { resolveClaudeCode } from "./resolve.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const tokensOf = async (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-cc-comments-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const loadout = resolveClaudeCode(await discoverClaudeCode(await openProject(root)), { cwd: "", files: [] });
  return Object.fromEntries(loadout.rules.map((rule) => [rule.path, rule.tokens]));
};

const NOTE = "<!-- A long note for the people who edit this file, which Claude Code never sends to the model. -->\n";

// Claude Code drops a comment that stands as its own block, in CLAUDE.md, its rules, and its imports.
test.each<[string, string]>([
  ["CLAUDE.md", "# Rules\n\nUse Kotlin.\n"],
  [".claude/rules/style.md", "Prefer small functions.\n"],
])("%s costs the same with a block comment", async (path, text) => {
  const plain = await tokensOf({ [path]: text });
  const commented = await tokensOf({ [path]: `${NOTE}\n${text}` });
  expect(commented[path]).toBe(plain[path]);
});

test("a comment inside a line still counts", async () => {
  const plain = await tokensOf({ "CLAUDE.md": "Use Kotlin.\n" });
  const inline = await tokensOf({ "CLAUDE.md": `Use Kotlin. ${NOTE}` });
  expect(inline["CLAUDE.md"] ?? 0).toBeGreaterThan(plain["CLAUDE.md"] ?? 0);
});
