import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "../project.ts";
import { discoverCursor } from "./discover.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const legacyFindings = async (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-cursorrules-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const inventory = await discoverCursor(await openProject(root));
  return inventory.problems.filter(({ key }) => key === "lint.legacyCursorrules").map(({ path }) => path);
};

test.each<[string, Record<string, string>, string[]]>([
  [".cursorrules at the root", { ".cursorrules": "Use strict mode.\n" }, [".cursorrules"]],
  [
    ".cursorrules beside .cursor/rules",
    { ".cursorrules": "a\n", ".cursor/rules/a.mdc": "---\nalwaysApply: true\n---\nb\n" },
    [".cursorrules"],
  ],
  ["rules in .cursor/rules only", { ".cursor/rules/a.mdc": "---\nalwaysApply: true\n---\nb\n" }, []],
  ["a .cursorrules in a subfolder, which Cursor never reads", { "app/.cursorrules": "a\n" }, []],
  ["AGENTS.md only", { "AGENTS.md": "a\n" }, []],
])("%s", async (_, files, expected) => {
  expect(await legacyFindings(files)).toEqual(expected);
});
