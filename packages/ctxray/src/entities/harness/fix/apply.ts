import { chmod, mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { $ } from "bun";
import type { Edit } from "./model.ts";

const isRepository = async (root: string) =>
  (await $`git rev-parse --is-inside-work-tree`.cwd(root).quiet().nothrow()).exitCode === 0;

const isTracked = async (root: string, path: string) =>
  (await $`git ls-files -z -- ${path}`.cwd(root).quiet().nothrow()).stdout.length > 0;

// git keeps the history of a moved file. Every move goes through a temporary name, so one that changes only
// the letter case works on macOS and Windows, where both names are one file.
const move = async (root: string, from: string, to: string, git: boolean) => {
  await mkdir(dirname(join(root, to)), { recursive: true });
  const step = `${from}.ctxray-move`;
  if (git && (await isTracked(root, from))) {
    await $`git mv -- ${from} ${step}`.cwd(root).quiet();
    await $`git mv -- ${step} ${to}`.cwd(root).quiet();
    return;
  }
  await rename(join(root, from), join(root, step));
  await rename(join(root, step), join(root, to));
};

// Read becomes read and execute: rw-r--r-- turns into rwxr-xr-x.
const makeExecutable = async (path: string) => {
  const { mode } = await stat(path);
  await chmod(path, mode | ((mode & 0o444) >> 2));
};

// Writes the edits into the project at `root`, one after another.
export const applyEdits = async (root: string, edits: readonly Edit[]): Promise<void> => {
  const git = edits.some((edit) => edit.kind === "move") && (await isRepository(root));
  for (const edit of edits) {
    if (edit.kind === "move") await move(root, edit.from, edit.to, git);
    else if (edit.kind === "chmod") await makeExecutable(join(root, edit.path));
    else {
      await mkdir(dirname(join(root, edit.path)), { recursive: true });
      await writeFile(join(root, edit.path), edit.bytes);
    }
  }
};
