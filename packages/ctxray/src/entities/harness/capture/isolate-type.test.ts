import { afterAll, expect, test } from "bun:test";
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "../project.ts";
import { createCopy } from "./isolate.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const git = (root: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root });

const asFile = (path: string) => writeFileSync(path, "Old copy.\n");
const asLink = (path: string) => symlinkSync("CLAUDE.md", path);

// git status says `T` for a file that became a symlink, or a symlink that became a file. The copy is a clone
// of HEAD, so the old one has to go first: a link can't go over a file, and a file copied over a link lands
// in the file it leads to.
test.each([
  ["a file that is a symlink now", asFile, asLink, true],
  ["a symlink that is a file now", asLink, asFile, false],
])("the copy holds %s as it is in the working tree", async (_, before, after, link) => {
  for (const staged of [false, true]) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-isolate-")));
    roots.push(root);
    writeFileSync(join(root, "CLAUDE.md"), "Rules.\n");
    before(join(root, "AGENTS.md"));
    git(root, "init", "-q");
    git(root, "add", "-A");
    git(root, "commit", "-qm", "init");
    rmSync(join(root, "AGENTS.md"));
    after(join(root, "AGENTS.md"));
    if (staged) git(root, "add", "-A");
    const copy = await createCopy(await openProject(root), new Set());
    roots.push(dirname(copy.work));
    expect(lstatSync(join(copy.work, "AGENTS.md")).isSymbolicLink()).toBe(link);
    expect(readFileSync(join(copy.work, "CLAUDE.md"), "utf8")).toBe("Rules.\n");
    expect(readFileSync(join(copy.work, "AGENTS.md"), "utf8")).toBe(link ? "Rules.\n" : "Old copy.\n");
  }
});
