import { afterAll, expect, test } from "bun:test";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "../project.ts";
import { createCopy } from "./isolate.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

test("symlinks stay symlinks, and the real file gets one canary for all its paths", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-isolate-")));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-outside-")));
  roots.push(root, outside);
  writeFileSync(join(root, "CLAUDE.md"), "Use bun.\n");
  symlinkSync("CLAUDE.md", join(root, "AGENTS.md"));
  writeFileSync(join(outside, "shared.md"), "Shared rules.\n");
  symlinkSync(join(outside, "shared.md"), join(root, "GEMINI.md"));
  const project = await openProject(root);
  const copy = await createCopy(project, new Set(["CLAUDE.md", "AGENTS.md", "GEMINI.md"]));
  roots.push(dirname(copy.work));

  expect(lstatSync(join(copy.work, "AGENTS.md")).isSymbolicLink()).toBe(true);
  expect(readlinkSync(join(copy.work, "AGENTS.md"))).toBe("CLAUDE.md");
  expect(readFileSync(join(copy.work, "CLAUDE.md"), "utf8")).toBe("Use bun.\n\n⟦ctx:CLAUDE.md⟧\n");
  expect(copy.aliases).toEqual({ "CLAUDE.md": ["AGENTS.md"] });
  // A link out of the project leads to a file ctxray must never write.
  expect(readFileSync(join(outside, "shared.md"), "utf8")).toBe("Shared rules.\n");
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe("Use bun.\n");
});

test("a repository copy is the working tree: uncommitted changes and files hidden from git status", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-isolate-")));
  roots.push(root);
  const git = (...args: string[]) =>
    Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });
  writeFileSync(join(root, "AGENTS.md"), "Root.\n");
  writeFileSync(join(root, "CLAUDE.md"), "Committed.\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("update-index", "--skip-worktree", "AGENTS.md");
  rmSync(join(root, "AGENTS.md"));
  writeFileSync(join(root, "CLAUDE.md"), "Edited.\n");
  writeFileSync(join(root, "new.md"), "Untracked.\n");
  writeFileSync(join(root, ".gitignore"), "CLAUDE.local.md\n");
  writeFileSync(join(root, "CLAUDE.local.md"), "Mine.\n");
  const opened = await openProject(root);
  expect(opened.files).not.toContain("AGENTS.md");
  const copy = await createCopy(opened, new Set(["CLAUDE.local.md"]));
  roots.push(dirname(copy.work));
  expect(readFileSync(join(copy.work, "CLAUDE.local.md"), "utf8")).toBe("Mine.\n\n⟦ctx:CLAUDE.local.md⟧\n");
  expect(lstatExists(join(copy.work, "AGENTS.md"))).toBe(false);
  expect(readFileSync(join(copy.work, "CLAUDE.md"), "utf8")).toBe("Edited.\n");
  expect(readFileSync(join(copy.work, "new.md"), "utf8")).toBe("Untracked.\n");
});

const lstatExists = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

// A link in the index that is a real folder in the working tree: the link comes out of the clone before the
// folder's files go in, or they would land behind it, in .claude/skills.
test("a committed link swapped for a folder is a folder in the copy", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-isolate-")));
  roots.push(root);
  const git = (...args: string[]) =>
    Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });
  mkdirSync(join(root, ".claude/skills/a"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/a/SKILL.md"), "a\n");
  mkdirSync(join(root, ".agents"));
  symlinkSync("../.claude/skills", join(root, ".agents/skills"));
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  rmSync(join(root, ".agents/skills"));
  mkdirSync(join(root, ".agents/skills/a"), { recursive: true });
  writeFileSync(join(root, ".agents/skills/a/SKILL.md"), "own\n");
  const copy = await createCopy(await openProject(root), new Set());
  roots.push(dirname(copy.work));
  expect(lstatSync(join(copy.work, ".agents/skills")).isDirectory()).toBe(true);
  expect(readFileSync(join(copy.work, ".agents/skills/a/SKILL.md"), "utf8")).toBe("own\n");
  expect(readFileSync(join(copy.work, ".claude/skills/a/SKILL.md"), "utf8")).toBe("a\n");
});
