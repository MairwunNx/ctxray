import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { $ } from "bun";
import type { ProjectCopy } from "#entities/harness/index.ts";
import { cloneTree } from "#shared/infra/index.ts";

// Git in the copy, without the user's config and hooks.
const envOf = (work: string) => ({
  PATH: process.env["PATH"] ?? "/usr/bin:/bin",
  HOME: dirname(work),
  GIT_CONFIG_NOSYSTEM: "1",
});
const IDENTITY = ["-c", "user.name=ctxray", "-c", "user.email=ctxray@localhost", "-c", "commit.gpgsign=false"];

export const commitAll = async (work: string, message: string) => {
  await $`git add -A`.cwd(work).env(envOf(work)).quiet();
  await $`git ${IDENTITY} -c core.hooksPath=/dev/null commit -q --no-verify --allow-empty -m ${message}`
    .cwd(work)
    .env(envOf(work))
    .quiet();
  return (await $`git rev-parse HEAD`.cwd(work).env(envOf(work)).quiet().text()).trim();
};

// A file back to a commit, the last one by default, or gone when it came later.
export const restore = async (work: string, path: string, revision = "HEAD") => {
  const tracked = await $`git cat-file -e ${`${revision}:${path}`}`.cwd(work).env(envOf(work)).quiet().nothrow();
  if (tracked.exitCode === 0) await $`git checkout -q ${revision} -- ${path}`.cwd(work).env(envOf(work)).quiet();
  else await rm(join(work, path), { force: true });
};

export const headOf = async (work: string) =>
  (await $`git rev-parse HEAD`.cwd(work).env(envOf(work)).quiet().text()).trim();

// The files that differ from a commit, new ones included.
export const changedSince = async (work: string, revision: string): Promise<string[]> => {
  await $`git add -A`.cwd(work).env(envOf(work)).quiet();
  const names = await $`git diff --cached --name-only --no-renames -z ${revision}`
    .cwd(work)
    .env(envOf(work))
    .quiet()
    .text();
  return names.split("\0").filter((name) => name !== "");
};

// The patch from a commit to the files as they are: renames as renames, the execute bit as a mode change.
export const diffSince = async (work: string, revision: string): Promise<string> => {
  await $`git add -A`.cwd(work).env(envOf(work)).quiet();
  return $`git diff --cached -M --no-color --no-ext-diff ${revision}`.cwd(work).env(envOf(work)).quiet().text();
};

// The copy a round's harness starts from: the work so far, committed, with the locked files redacted, so the
// model never reads a secret.
export const stageCopy = async (
  work: string,
  locked: readonly string[],
  redact: (text: string) => string,
  reportFile: string,
): Promise<ProjectCopy & { remove: () => Promise<void> }> => {
  const root = await mkdtemp(join(tmpdir(), "ctxray-stage-"));
  const staged = join(root, "work");
  await cloneTree(work, staged);
  for (const path of locked) {
    const file = Bun.file(join(staged, path));
    if (await file.exists()) await Bun.write(file, redact(await file.text()));
  }
  await commitAll(staged, "ctxray");
  // The report's folder is there, so a harness that writes through the shell, like Codex, can write it.
  await mkdir(dirname(join(staged, reportFile)), { recursive: true });
  return { work: staged, aliases: {}, remove: () => rm(root, { recursive: true, force: true }) };
};
