import { lstat, realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { $ } from "bun";

// Without git, the nearest folder above with a `.git`, a folder in a clone and a file in a worktree, is the root:
// the config search stops at the same one.
const repoAbove = async (dir: string): Promise<string | undefined> => {
  if (await lstat(join(dir, ".git")).catch(() => undefined)) return dir;
  const parent = dirname(dir);
  return parent === dir ? undefined : repoAbove(parent);
};

// The repository that holds `dir`, or `dir` itself outside one. Both come back without symlinks, so a path
// relative to the root never climbs out through /tmp → /private/tmp.
export const findRoot = async (dir: string): Promise<{ root: string; dir: string }> => {
  const real = await realpath(dir);
  const git = await $`git rev-parse --show-toplevel`.cwd(real).quiet().nothrow();
  const root = git.exitCode === 0 ? resolve(git.stdout.toString().trim()) : ((await repoAbove(real)) ?? real);
  return { root: await realpath(root), dir: real };
};
