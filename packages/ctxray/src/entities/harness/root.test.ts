import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { findRoot } from "./root.ts";

const top = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-root-")));
afterAll(() => rmSync(top, { recursive: true, force: true }));

const project = (name: string, dotGit: "repo" | "folder" | "file" | "none") => {
  const root = join(top, name);
  mkdirSync(join(root, "app", "src"), { recursive: true });
  if (dotGit === "folder") mkdirSync(join(root, ".git"));
  if (dotGit === "file") writeFileSync(join(root, ".git"), "gitdir: ../nowhere\n");
  return root;
};

// git can't read a `.git` that isn't a repository, just as it can't run where it isn't installed.
test.each([
  ["a repository", "repo", true],
  ["a .git folder git can't read", "folder", true],
  ["a .git file of a worktree git can't read", "file", true],
  ["no .git at all", "none", false],
] as const)("from a subfolder of %s", async (name, dotGit, fromTop) => {
  const root = project(name.replaceAll(/\W/g, "-"), dotGit);
  if (dotGit === "repo") await $`git init -q`.cwd(root).quiet();
  const dir = join(root, "app", "src");
  expect(await findRoot(dir)).toEqual({ root: fromTop ? root : dir, dir });
});
