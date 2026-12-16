import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { gitignoreRules } from "#shared/glob/index.ts";
import { inside, linkTarget } from "#shared/infra/index.ts";

// ctxray's own folders: reports, and the harness cache CI keeps inside the project (the GitLab template does).
// No harness reads them, and a cached build is thousands of files.
export const OWN = [".ctxray", ".ctxray-cache"];
const SKIPPED = new Set([".git", "node_modules"]);

// A linked folder counts when it stays inside the project, once: a link back up would walk forever. One that
// leaves the project is a folder too, with nothing behind it.
const linkedFolder = async (root: string, path: string, seen: Set<string>) => {
  const target = await realpath(join(root, path)).catch(() => undefined);
  if (target === undefined || (await readdir(target).catch(() => undefined)) === undefined) return undefined;
  if (inside(root, target) === undefined) return "outside";
  if (seen.has(target)) return "seen";
  seen.add(target);
  return "inside";
};

type Rules = { dir: string; decide: ReturnType<typeof gitignoreRules> };

const rulesOf = async (root: string, dir: string, file: string): Promise<Rules | undefined> => {
  const text = await readFile(join(root, file), "utf8").catch(() => undefined);
  return text === undefined ? undefined : { dir, decide: gitignoreRules(text.split(/\r?\n/)) };
};

// The deepest .gitignore with a word on the path has the last one, as in git.
const ignored = (rules: readonly Rules[], path: string, isDir: boolean) => {
  let answer = false;
  for (const { dir, decide } of rules) {
    const relative = dir === "" ? path : path.slice(dir.length + 1);
    answer = decide(isDir ? `${relative}/` : relative) ?? answer;
  }
  return answer;
};

// The project's files without git, read the way git would list them: what .gitignore at any depth and
// .git/info/exclude hide stays out, and so does a folder with a .git of its own, a nested repository or a
// worktree. A linked folder inside the project counts with its files, as the list from git does.
export const walkFiles = async (root: string) => {
  const files: string[] = [];
  const outside: { path: string; target: string }[] = [];
  const links: string[] = [];
  const exclude = await rulesOf(root, "", ".git/info/exclude");
  const seen = new Set<string>();
  const visit = async (dir: string, inherited: readonly Rules[]) => {
    const entries = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []);
    const names = new Set(entries.map((entry) => entry.name));
    if (dir !== "" && names.has(".git")) return;
    const own = names.has(".gitignore") ? await rulesOf(root, dir, join(dir, ".gitignore")) : undefined;
    const rules = own ? [...inherited, own] : inherited;
    const folders: string[] = [];
    for (const entry of entries) {
      const path = dir === "" ? entry.name : `${dir}/${entry.name}`;
      if (SKIPPED.has(entry.name) || (dir === "" && OWN.includes(entry.name))) continue;
      const link = entry.isSymbolicLink();
      const linked = link ? await linkedFolder(root, path, seen) : undefined;
      const isDir = entry.isDirectory() || linked !== undefined;
      if (ignored(rules, path, isDir)) continue;
      if (linked !== undefined) links.push(path);
      if (linked === "outside") outside.push({ path, target: await linkTarget(join(root, path)) });
      else if (linked === "seen") continue;
      else if (isDir) folders.push(path);
      else if (entry.isFile() || (link && (await Bun.file(join(root, path)).exists()))) files.push(path);
    }
    await Promise.all(folders.map((folder) => visit(folder, rules)));
  };
  await visit("", exclude ? [exclude] : []);
  // File systems walk a folder in their own order: sorted, the list reads the same on every machine.
  return { files: files.sort(), outside, links: links.sort() };
};
