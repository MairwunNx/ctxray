import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { inParallel } from "#shared/infra/index.ts";

// A file's size and modification time, by its path relative to the folder: enough to tell that it changed
// without reading 90,000 files.
export type TreeStamps = ReadonlyMap<string, string>;

// Git's own folders, nested repositories' too, and ctxray's: nothing the agent changes in them is its work.
const SKIPPED = new Set([".git", ".ctxray", ".ctxray-cache"]);

// Every file and symlink under the root, a level at a time. A symlink is a file here: the walk never leaves the
// copy through one.
const filesOf = async (root: string) => {
  const files: string[] = [];
  let dirs = [""];
  while (dirs.length > 0) {
    const next: string[] = [];
    await inParallel(dirs, async (dir) => {
      for (const entry of await readdir(join(root, dir), { withFileTypes: true }).catch(() => [])) {
        if (SKIPPED.has(entry.name)) continue;
        const path = dir === "" ? entry.name : `${dir}/${entry.name}`;
        (entry.isDirectory() ? next : files).push(path);
      }
    });
    dirs = next;
  }
  return files;
};

export const stampTree = async (root: string): Promise<TreeStamps> => {
  const files = await filesOf(root);
  const stamps = await inParallel(files, (path) =>
    lstat(join(root, path), { bigint: true }).then(
      (stats) => `${stats.size}:${stats.mtimeNs}`,
      () => undefined,
    ),
  );
  return new Map(files.flatMap((path, index) => (stamps[index] === undefined ? [] : [[path, stamps[index]]])));
};

// The files written, created, or deleted since the stamps were taken, relative to the root and sorted.
export const changedSince = async (root: string, before: TreeStamps): Promise<string[]> => {
  const after = await stampTree(root);
  const written = [...after].filter(([path, stamp]) => before.get(path) !== stamp).map(([path]) => path);
  const deleted = [...before.keys()].filter((path) => !after.has(path));
  return [...written, ...deleted].sort();
};
