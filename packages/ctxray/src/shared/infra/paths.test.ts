import { expect, test } from "bun:test";
import { posix, win32 } from "node:path";
import { insideWith } from "./paths.ts";

test.each([
  ["posix", posix, "/work/repo", "/work/repo/.claude/skills", ".claude/skills"],
  ["posix", posix, "/work/repo", "/work/repo-2/CLAUDE.md", undefined],
  ["posix", posix, "/work/repo", "/work/repo", undefined],
  ["posix", posix, "/work/repo", "/work/..repo/x", undefined],
  ["win32", win32, "C:\\Users\\me\\my app", "C:\\Users\\me\\my app\\.agents\\skills", ".agents/skills"],
  ["win32", win32, "C:\\Users\\me\\my app", "c:/Users/me/my app/src/Charge.kt", "src/Charge.kt"],
  ["win32", win32, "C:\\Users\\me\\my app", "C:\\Users\\me\\other\\CLAUDE.md", undefined],
  ["win32", win32, "C:\\Users\\me\\my app", "D:\\my app\\CLAUDE.md", undefined],
])("%s: %s holds %s as %p", (_, paths, dir, path, expected) => {
  expect(insideWith(paths)(dir, path)).toBe(expected);
});
