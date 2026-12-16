import { expect, test } from "bun:test";
import { posix, win32 } from "node:path";
import { insideWith, relativePosix, shownPath } from "./paths.ts";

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

test("relativePosix joins with / whatever the system", () => {
  expect(relativePosix("/repo", "/repo/tests/a.ctxray.ts")).toBe("tests/a.ctxray.ts");
});

test.each<[string, { near?: string; home?: string }, string]>([
  ["/repo/ci/ctxray.json", { near: "/repo" }, "ci/ctxray.json"],
  ["/home/me/.cursor/mcp.json", { near: "/repo", home: "/home/me" }, "~/.cursor/mcp.json"],
  ["/home/me", { home: "/home/me" }, "~"],
  ["/home/meow/x", { home: "/home/me" }, "/home/meow/x"],
  ["/etc/ctxray.json", { near: "/repo", home: "/home/me" }, "/etc/ctxray.json"],
])("shownPath(%s, %o) is %s", (path, where, shown) => {
  expect(shownPath(path, where)).toBe(shown);
});
