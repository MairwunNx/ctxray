import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { createCopy, type Project } from "#entities/harness/index.ts";
import { inParallel } from "#shared/infra/index.ts";

// The copy fixes go into first: a committed clone of the project as it is now, with the files git ignores
// that a harness reads anyway, like CLAUDE.local.md.
export type FixCopy = { work: string; reset: () => Promise<void>; remove: () => Promise<void> };

export const copyForFix = async (project: Project, ignored: readonly string[]): Promise<FixCopy> => {
  const { work } = await createCopy(project, new Set());
  const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: dirname(work), GIT_CONFIG_NOSYSTEM: "1" };
  const copyIgnored = () =>
    inParallel(ignored, async (path) => {
      await mkdir(dirname(join(work, path)), { recursive: true });
      await copyFile(join(project.root, path), join(work, path)).catch(() => {});
    });
  await copyIgnored();
  return {
    work,
    // Back to the project as it was, for another attempt.
    reset: async () => {
      await $`git reset -q --hard`.cwd(work).env(env).quiet();
      await $`git clean -qfd`.cwd(work).env(env).quiet();
      await copyIgnored();
    },
    remove: () => rm(dirname(work), { recursive: true, force: true }),
  };
};

// What the fixes changed, as a patch git applies: renames as renames, the execute bit as a mode change.
export const diffOf = async (work: string): Promise<string> => {
  const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: dirname(work), GIT_CONFIG_NOSYSTEM: "1" };
  await $`git add -A`.cwd(work).env(env).quiet();
  return $`git diff --cached -M --no-color --no-ext-diff HEAD`.cwd(work).env(env).quiet().text();
};
