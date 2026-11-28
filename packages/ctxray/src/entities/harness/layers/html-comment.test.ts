import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { htmlCommentsIn } from "./html-comment.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const findings = async (harness: HarnessId, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-comments-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  return (await htmlCommentsIn(project, await adapter.discover(project))).map(
    ({ severity, key, path, line }) => `${severity} ${key} ${path}:${line}`,
  );
};

const TEXT = [
  "# Rules", // 1
  "<!-- TODO: drop after the Gradle 9 move -->", // 2
  "Use Kotlin. <!-- not Java --> Always.", // 3
  "<!-- ctxray-ignore broken-link: generated docs -->", // 4
  "```md", // 5
  "<!-- an example in code -->", // 6
  "```", // 7
].join("\n");

test.each<[HarnessId, string, string[]]>([
  ["claude-code", "CLAUDE.md", ["info lint.htmlCommentInline CLAUDE.md:3"]],
  ["claude-code", ".claude/rules/style.md", ["info lint.htmlCommentInline .claude/rules/style.md:3"]],
  ["codex", "AGENTS.md", ["info lint.htmlComment AGENTS.md:2", "info lint.htmlComment AGENTS.md:3"]],
  ["gemini-cli", "GEMINI.md", ["info lint.htmlComment GEMINI.md:2", "info lint.htmlComment GEMINI.md:3"]],
  ["opencode", "AGENTS.md", ["info lint.htmlComment AGENTS.md:2", "info lint.htmlComment AGENTS.md:3"]],
  ["cursor-cli", "CLAUDE.md", ["info lint.htmlComment CLAUDE.md:2", "info lint.htmlComment CLAUDE.md:3"]],
])("%s: %s", async (harness, path, expected) => {
  expect(await findings(harness, { [path]: TEXT })).toEqual(expected);
});

test("a file without comments stays quiet", async () => {
  expect(await findings("codex", { "AGENTS.md": "# Rules\nUse Kotlin.\n" })).toEqual([]);
});
