import { realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  applyEdits,
  filesToRead,
  findingId,
  fixerOf,
  type Problem,
  type Project,
  planFixes,
  type Skip,
  type TaggedEdit,
} from "#entities/harness/index.ts";
import { inParallel } from "#shared/infra/index.ts";
import type { FixCopy } from "./copy.ts";
import type { Checked, Item } from "./findings.ts";

// A fix can leave a finding another fix takes, like `.cursorrule` renamed to the legacy `.cursorrules`, so
// fixes run in rounds until nothing changes, as ESLint's do.
const ROUNDS = 5;

export type Attempt = { baseline: Item[]; after: Item[]; edits: TaggedEdit[]; skipped: Map<string, Skip> };

// A finding about a file behind a symlink gets fixed in the real file, under its path in the project. One
// that leaves the project stays as it is.
const inProject = async (project: Project, problem: Problem): Promise<Problem | Skip> => {
  const real = await realpath(join(project.root, problem.path)).catch(() => undefined);
  if (real === undefined) return problem;
  const path = relative(project.root, real).split(sep).join("/");
  if (path.startsWith("..")) return { skip: "fix.outside" };
  return path === problem.path ? problem : { ...problem, path };
};

const readFiles = async (root: string, paths: readonly string[]) => {
  const bytes = await inParallel(paths, (path) =>
    Bun.file(join(root, path))
      .bytes()
      .catch(() => undefined),
  );
  return new Map(paths.flatMap((path, index) => (bytes[index] ? [[path, bytes[index]] as const] : [])));
};

// One round: the fixes of what the check found, written into the copy. Edits and skips name the finding as
// the check reported it, before the symlink came off its path.
const round = async (checked: Checked, excluded: ReadonlySet<string>) => {
  const todo = checked.items.filter(
    ({ problem, policy }) => !policy && fixerOf(problem) && !excluded.has(findingId(problem)),
  );
  const skipped = new Map<string, Skip>();
  const originOf = new Map<string, string>();
  const problems: Problem[] = [];
  for (const { problem } of todo) {
    const found = await inProject(checked.project, problem);
    if ("skip" in found) skipped.set(findingId(problem), found);
    else {
      originOf.set(findingId(found), findingId(problem));
      problems.push(found);
    }
  }
  const contents = await readFiles(checked.project.root, filesToRead(problems));
  const plan = planFixes(problems, checked.project.files, contents, checked.project.links);
  for (const [id, skip] of plan.skipped) skipped.set(originOf.get(id) ?? id, skip);
  const edits = plan.edits.map((edit) => ({ ...edit, origin: originOf.get(edit.origin) ?? edit.origin }));
  return { edits, skipped };
};

// Fixes the copy from scratch, leaving out the findings in `excluded`.
export const attemptFixes = async (
  copy: FixCopy,
  check: (root: string) => Promise<Checked>,
  excluded: ReadonlySet<string>,
): Promise<Attempt> => {
  await copy.reset();
  let checked = await check(copy.work);
  const baseline = checked.items;
  const edits: TaggedEdit[] = [];
  const skipped = new Map<string, Skip>();
  for (let index = 0; index < ROUNDS; index++) {
    const found = await round(checked, excluded);
    for (const [id, skip] of found.skipped) skipped.set(id, skip);
    if (found.edits.length === 0) break;
    await applyEdits(copy.work, found.edits);
    edits.push(...found.edits);
    checked = await check(copy.work);
  }
  return { baseline, after: checked.items, edits, skipped };
};
