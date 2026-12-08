import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changedSince, stampTree } from "./tree-stamps.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];

// A project copy as a session gets it: a committed repository, here with a repository of its own inside.
const copyWith = (files: Record<string, string>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-stamps-")));
  roots.push(root);
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [path, text] of Object.entries(files)) put(path, text);
  const git = (cwd: string, ...args: string[]) => Bun.spawnSync(["git", ...IDENTITY, ...args], { cwd });
  for (const repo of [join(root, "feature/search"), root]) {
    git(repo, "init", "-q");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "init");
  }
  return { root, put };
};

const PROJECT = {
  ".gitignore": "local.properties\n",
  "build.gradle.kts": "plugins {}\n",
  "local.properties": "sdk.dir=/sdk\n",
  "src/App.kt": "fun main() {}\n",
  "feature/search/src/Search.kt": "class Search\n",
};

// What the agent changed is what differs in the copy's files, whatever git thinks of them (BUGS 4).
test.each<[string, Record<string, string | null>, string[]]>([
  ["an edit", { "build.gradle.kts": "plugins { kotlin }\n" }, ["build.gradle.kts"]],
  ["an edit of the same size", { "src/App.kt": "fun mine() {}\n" }, ["src/App.kt"]],
  ["a file git ignores", { "local.properties": "sdk.dir=/other\n" }, ["local.properties"]],
  [
    "inside a nested repository",
    { "feature/search/src/Search.kt": "class Search2\n" },
    ["feature/search/src/Search.kt"],
  ],
  ["a new file and a deleted one", { "src/New.kt": "", "src/App.kt": null }, ["src/App.kt", "src/New.kt"]],
  ["git and ctxray's own folders", { ".git/x": "", ".ctxray/report.md": "", ".ctxray-cache/a": "" }, []],
])("%s", async (_, writes, expected) => {
  const { root, put } = copyWith(PROJECT);
  const before = await stampTree(root);
  for (const [path, text] of Object.entries(writes)) {
    if (text === null) rmSync(join(root, path));
    else put(path, text);
  }
  expect(await changedSince(root, before)).toEqual(expected);
});
