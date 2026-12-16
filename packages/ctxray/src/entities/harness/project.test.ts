import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { $ } from "bun";
import { openProject } from "./project.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const FILES = {
  "CLAUDE.md": "",
  ".ctxray/report/index.html": "",
  ".ctxray-cache/harnesses/claude-code/2.1.0/CLAUDE.md": "",
  "docs/.ctxray-cache/CLAUDE.md": "",
};

// CI keeps the harness cache inside the project, as the GitLab template does: no harness reads it.
test.each([false, true])("ctxray's own folders aren't project files (git: %p)", async (git) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-project-"));
  roots.push(root);
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (git) await $`git init -q`.cwd(root).quiet();
  expect([...(await openProject(root)).files].sort()).toEqual(["CLAUDE.md", "docs/.ctxray-cache/CLAUDE.md"]);
});

const IGNORED = {
  "AGENTS.md": "",
  ".gitignore": "vendor/\n*.log\n",
  "vendor/pkg/AGENTS.md": "",
  "app/.gitignore": "build\n!keep.log\n",
  "app/keep.log": "",
  "app/run.log": "",
  "app/build/CLAUDE.md": "",
  "app/src/CLAUDE.md": "",
  "notes/private.md": "",
};

// A nested repository and a worktree: their files belong to another project.
const OTHERS = {
  "nested/.git/HEAD": "",
  "nested/AGENTS.md": "",
  ".claude/worktrees/x/.git": "gitdir: /elsewhere\n",
  ".claude/worktrees/x/AGENTS.md": "",
};

const commit = (root: string) => $`git -c user.name=t -c user.email=t@t commit -q --allow-empty -m t`.cwd(root).quiet();

// The list reads the same with git and without it: .gitignore at any depth, .git/info/exclude, and no folder
// that holds a .git of its own.
test.each([false, true])("files skip what .gitignore hides and other repositories (git: %p)", async (git) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-project-"));
  roots.push(root);
  if (git) await $`git init -q`.cwd(root).quiet();
  else mkdirSync(join(root, ".git/info"), { recursive: true });
  const files = { ...IGNORED, ...(git ? {} : OTHERS), ".git/info/exclude": "notes/\n" };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (git) {
    await commit(root);
    await $`git worktree add -q .claude/worktrees/x`.cwd(root).quiet();
    await $`git init -q nested`.cwd(root).quiet();
    writeFileSync(join(root, ".claude/worktrees/x/AGENTS.md"), "");
    writeFileSync(join(root, "nested/AGENTS.md"), "");
  }
  const project = await openProject(root);
  expect([...project.files].sort()).toEqual([
    ".gitignore",
    "AGENTS.md",
    "app/.gitignore",
    "app/keep.log",
    "app/src/CLAUDE.md",
  ]);
  expect(project.dirs).not.toContain(".claude/worktrees/x");
  expect(project.dirs).not.toContain("nested");
});

// A link out of the project counts as a folder with nothing behind it, and the project names it.
test.each([false, true])("a link out of the project is named, not walked (git: %p)", async (git) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-project-"));
  const shared = mkdtempSync(join(tmpdir(), "ctxray-shared-"));
  roots.push(root, shared);
  writeFileSync(join(shared, "SKILL.md"), "");
  mkdirSync(join(root, ".claude"));
  symlinkSync(shared, join(root, ".claude/skills"));
  writeFileSync(join(root, "CLAUDE.md"), "");
  if (git) await $`git init -q`.cwd(root).quiet();
  const project = await openProject(root);
  expect(project.files).toEqual(["CLAUDE.md"]);
  expect(project.outside).toEqual([{ path: ".claude/skills", target: shared.split(sep).join("/") }]);
  expect(project.links).toEqual([".claude/skills"]);
});

// The index holds .agents/skills as a link, the working tree as a real folder: git lists the folder's files as
// untracked, and the link is gone. Each file counts once, and nothing hides behind a link that isn't there.
test("a committed link swapped for a folder counts its files once", async () => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-project-"));
  roots.push(root);
  mkdirSync(join(root, ".claude/skills/a"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/a/SKILL.md"), "a\n");
  mkdirSync(join(root, ".agents"));
  symlinkSync("../.claude/skills", join(root, ".agents/skills"));
  await $`git init -q && git add -A`.cwd(root).quiet();
  await commit(root);
  rmSync(join(root, ".agents/skills"));
  mkdirSync(join(root, ".agents/skills/a"), { recursive: true });
  writeFileSync(join(root, ".agents/skills/a/SKILL.md"), "a\n");
  const project = await openProject(root);
  expect([...project.files].sort()).toEqual([".agents/skills/a/SKILL.md", ".claude/skills/a/SKILL.md"]);
  expect(project.links).toEqual([]);
});
