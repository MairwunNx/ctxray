import { lstat, readdir, readlink, realpath, stat } from "node:fs/promises";
import { join, posix, resolve } from "node:path";
import { $ } from "bun";
import { matchesGitignore } from "#shared/glob/index.ts";
import { inParallel } from "#shared/infra/index.ts";
import { OWN, walkFiles } from "./walk.ts";

// The repository under test, read-only. Paths are relative to the root, with `/`, and "" is the root itself.
export type Project = {
  root: string;
  // Files the repository holds: tracked and untracked, without what .gitignore hides.
  files: readonly string[];
  dirs: readonly string[];
  read: (path: string) => Promise<string | undefined>;
  // Reads in parallel and answers in the order of `paths`.
  readAll: (paths: readonly string[]) => Promise<(string | undefined)[]>;
  exists: (path: string) => Promise<boolean>;
  // Symlinks to folders outside the root, with their targets as written: nothing behind them counts.
  outside: readonly { path: string; target: string }[];
  // Every symlink to a folder, inside the root or out: a file written under one lands behind it.
  links: readonly string[];
};

const NOT_OWN = OWN.map((folder) => `:(exclude)${folder}`);

const nulSeparated = (text: string) => text.split("\0").filter((entry) => entry !== "");

// git lists a symlink to a folder as one entry, like `.claude/skills -> ../.agents/skills`. Harnesses follow
// the link, so the files behind it count under the link's path. Links that leave the project don't.
const behindLinks = async (root: string, links: readonly string[]) => {
  const found: string[] = [];
  const folders = new Set<string>();
  const outside: { path: string; target: string }[] = [];
  for (const link of links) {
    const target = await realpath(join(root, link)).catch(() => undefined);
    if (target === undefined || !(await stat(target)).isDirectory()) continue;
    // The link is a folder, not a file, whether the files behind it count or not.
    folders.add(link);
    if (!target.startsWith(`${root}/`)) {
      outside.push({ path: link, target: await readlink(join(root, link)) });
      continue;
    }
    for await (const path of new Bun.Glob("**").scan({ cwd: target, dot: true, onlyFiles: true })) {
      found.push(`${link}/${path.replaceAll("\\", "/")}`);
    }
  }
  // File systems walk a folder in their own order: sorted, the list reads the same on every machine.
  return { found: found.sort(), folders, outside };
};

// Outside a repository, or without git installed, the exit code is not 0 and the walk takes over.
const gitFiles = async (root: string) => {
  // Untracked files cost git a walk of the whole tree, seconds in a large repository: ask for them once.
  const git = await $`git ls-files -z --cached -- . ${NOT_OWN}`.cwd(root).quiet().nothrow();
  if (git.exitCode !== 0) return undefined;
  // The other questions go to git at once: the walk for untracked files takes the longest, the rest fit in it.
  const [others, gone, verbose, stagedText] = await Promise.all([
    $`git ls-files -z --others --exclude-standard -- . ${NOT_OWN}`.cwd(root).quiet().text(),
    $`git ls-files -z --deleted`.cwd(root).quiet().text(),
    $`git ls-files -v -z`.cwd(root).quiet().text(),
    $`git ls-files -s -z`.cwd(root).quiet().text(),
  ]);
  // A nested repository or a worktree comes as one folder entry, `.claude/worktrees/x/`: another project's
  // files, which no harness reads as this one's.
  const untracked = nulSeparated(others).filter((path) => !path.endsWith("/"));
  // git lists what the index holds: a file deleted from the working tree, or hidden by skip-worktree, isn't
  // there for any harness to read.
  const deleted = new Set(nulSeparated(gone));
  const flagged = nulSeparated(verbose)
    .filter((entry) => entry.startsWith("S "))
    .map((entry) => entry.slice(2));
  const hidden = await inParallel(flagged, async (path) =>
    (await Bun.file(join(root, path)).exists()) ? undefined : path,
  );
  for (const path of hidden) if (path !== undefined) deleted.add(path);
  // Sorted like the walk without git, so both read the same.
  const files = [...nulSeparated(git.stdout.toString()), ...untracked].filter((path) => !deleted.has(path)).sort();
  // Tracked links carry mode 120000, untracked ones git knows nothing about. Either way lstat has the last word:
  // a link in the index can be a real folder in the working tree, whose files git already lists as untracked.
  const staged = nulSeparated(stagedText);
  const candidates = [
    ...staged.filter((entry) => entry.startsWith("120000 ")).map((entry) => entry.slice(entry.indexOf("\t") + 1)),
    ...untracked,
  ];
  const kinds = await inParallel(candidates, async (path) => {
    const found = await lstat(join(root, path)).catch(() => undefined);
    return found?.isSymbolicLink() ? "link" : found?.isDirectory() ? "folder" : undefined;
  });
  const links = [...new Set(candidates.filter((_, index) => kinds[index] === "link"))];
  const swapped = new Set(candidates.filter((_, index) => kinds[index] === "folder"));
  const { found, folders, outside } = await behindLinks(root, links);
  const listed = [...new Set([...files.filter((path) => !folders.has(path) && !swapped.has(path)), ...found])];
  return { files: listed, outside, links: [...folders].sort() };
};

// The repository that holds `dir`, or `dir` itself outside one. Both come back without symlinks, so a path
// relative to the root never climbs out through /tmp → /private/tmp.
export const findRoot = async (dir: string): Promise<{ root: string; dir: string }> => {
  const real = await realpath(dir);
  const git = await $`git rev-parse --show-toplevel`.cwd(real).quiet().nothrow();
  return { root: git.exitCode === 0 ? await realpath(resolve(git.stdout.toString().trim())) : real, dir: real };
};

export const parentDirs = (path: string): string[] => {
  const dirs = [""];
  const parts = path.split("/").slice(0, -1);
  for (let index = 1; index <= parts.length; index++) dirs.push(parts.slice(0, index).join("/"));
  return dirs;
};

export const openProject = async (root: string): Promise<Project> => {
  const { files, outside, links } = (await gitFiles(root)) ?? (await walkFiles(root));
  const known = new Set(files);
  const dirs = [...new Set(files.flatMap(parentDirs))].sort();
  // macOS and Windows open claude.md when asked for CLAUDE.md, Linux doesn't. CI runs on Linux, so ctxray
  // takes a file only under its exact name, and the same project reads the same on every system.
  const listings = new Map<string, Promise<Set<string>>>();
  const listing = (dir: string) => {
    const names =
      listings.get(dir) ??
      readdir(join(root, dir)).then(
        (entries) => new Set(entries),
        () => new Set<string>(),
      );
    listings.set(dir, names);
    return names;
  };
  const exactly = async (path: string) => {
    if (known.has(path)) return true;
    const parts = path.split("/");
    const names = await Promise.all(parts.map((_, index) => listing(parts.slice(0, index).join("/"))));
    return parts.every((part, index) => names[index]?.has(part));
  };
  // A file that isn't there needs no listing: the harnesses ask for CLAUDE.local.md and the like in every
  // folder, and listing each of them read 47,000 folders of a monorepo and kept their names.
  const read = async (path: string) => {
    const file = Bun.file(join(root, path));
    return (await file.exists()) && (await exactly(path)) ? file.text() : undefined;
  };
  // Ignored files like CLAUDE.local.md are missing from the list but still count.
  const exists = async (path: string) =>
    known.has(path) || ((await Bun.file(join(root, path)).exists()) && (await exactly(path)));
  const readAll = (paths: readonly string[]) => inParallel(paths, read);
  return { root, files, dirs, read, readAll, exists, outside, links };
};

export const joinPath = (dir: string, path: string): string => posix.normalize(dir === "" ? path : `${dir}/${path}`);

export const dirOf = (path: string): string => {
  const dir = posix.dirname(path);
  return dir === "." ? "" : dir;
};

// "" is the root, so every directory is inside it.
export const isInside = (path: string, dir: string): boolean => dir === "" || path.startsWith(`${dir}/`);

// The directory itself or one below it.
export const isWithin = (dir: string, ancestor: string): boolean => dir === ancestor || isInside(dir, ancestor);

// The root, the cwd, and every directory between them, from the top down.
export const chainTo = (cwd: string): string[] => (cwd === "" ? [""] : parentDirs(`${cwd}/.`));

// Cursor matches a rule's glob against the path from the rule's folder: `docker-compose*.yml` takes the one
// beside the rules, not one a folder deeper, as a .gitignore pattern would.
export const anchored = (glob: string) => (glob.includes("/") ? glob : `/${glob}`);

// The first pattern of `globs` that matches the file, relative to `dir`.
export const matchingGlob = (globs: readonly string[], dir: string, file: string): string | undefined => {
  if (!isInside(file, dir)) return undefined;
  const relative = dir === "" ? file : file.slice(dir.length + 1);
  return globs.find((pattern) => matchesGitignore(pattern, relative));
};

export type MatchedFile = { path: string; match: RegExpExecArray; text: string };

// Every file of the project whose path matches, read in parallel, in the project's order.
export const readMatching = async (project: Project, pattern: RegExp): Promise<MatchedFile[]> => {
  const matched = project.files.flatMap((path) => {
    const match = pattern.exec(path);
    return match ? [{ path, match }] : [];
  });
  const texts = await project.readAll(matched.map(({ path }) => path));
  return matched.flatMap((file, index) => {
    const text = texts[index];
    return text === undefined ? [] : [{ ...file, text }];
  });
};
