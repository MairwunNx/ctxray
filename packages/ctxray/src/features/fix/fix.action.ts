import { realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  applyEdits,
  DEFAULT_HARNESSES,
  findRoot,
  fixerOf,
  openProject,
  type Skip,
  type TaggedEdit,
} from "#entities/harness/index.ts";
import type { Config } from "#entities/user-config/index.ts";
import type { FixSuggestion, HarnessId } from "#shared/contract/index.ts";
import { inParallel } from "#shared/infra/index.ts";
import { type Attempt, attemptFixes } from "./lib/attempt.ts";
import { copyForFix, diffOf } from "./lib/copy.ts";
import { type CheckSettings, checkProject, type Item } from "./lib/findings.ts";
import { type Outcome, outcomesOf } from "./lib/outcomes.ts";
import { reviewableLines, suggest } from "./lib/suggestions.ts";
import { blame, newFindings } from "./lib/verify.ts";

// `base`: the revision a review compares with, so suggestions stay on the lines its diff shows.
export type FixRequest = { harnesses?: readonly HarnessId[] | undefined; dryRun: boolean; base?: string | undefined };

export type FixReport = {
  root: string;
  outcomes: Outcome[];
  diff: string; // the patch, empty when nothing changes
  changed: string[]; // the files the edits touch
  written: boolean;
  suggestions: FixSuggestion[]; // the text edits, as a review suggests them
  unsuggested: string[]; // changed files only the patch carries
};

// Each attempt takes back at least one fix that brought new findings, and the last one takes back all.
const ATTEMPTS = 4;

const settingsOf = (config: Config, harnesses: readonly HarnessId[] | undefined): CheckSettings => {
  const configured = Object.keys(config.harnesses) as HarnessId[];
  return {
    harnesses: harnesses ?? (configured.length > 0 ? configured : DEFAULT_HARNESSES),
    files: { lint: config.lint, limits: config.limitsInput, redact: config.redact.patterns },
    policies: config.policies,
    differences: !config.ignoreHarnessDifferences,
  };
};

const NO_FIXES = { after: [], edits: [], skipped: new Map<string, Skip>(), harmful: new Map<string, string[]>() };

const EMPTY = { diff: "", changed: [], written: false, suggestions: [], unsuggested: [] };

// The files as they are before the fixes, for the suggestions to say what they replace.
const readBefore = async (root: string, edits: readonly TaggedEdit[]) => {
  const paths = [...new Set(edits.flatMap((edit) => (edit.kind === "write" ? [edit.path] : [])))];
  const bytes = await inParallel(paths, (path) =>
    Bun.file(join(root, path))
      .bytes()
      .catch(() => undefined),
  );
  return new Map(paths.flatMap((path, index) => (bytes[index] ? [[path, bytes[index]] as const] : [])));
};

const pathsOf = (edits: readonly TaggedEdit[]) => [
  ...new Set(edits.flatMap((edit) => (edit.kind === "move" ? [edit.to] : [edit.path]))),
];

// Fixes go into a copy first. L1 and L2 run there again, and a fix that brings a new finding is taken back
// and the copy fixed anew without it. Only what survives reaches the working tree, and only without --dry-run.
export const createFixAction =
  (config: Config, cwd: string) =>
  async (request: FixRequest): Promise<FixReport> => {
    const { root } = await findRoot(await realpath(cwd));
    const project = await openProject(root);
    const settings = settingsOf(config, request.harnesses);
    const { items, inventories } = await checkProject(project, settings);
    const fixable = items.filter((item: Item) => !item.policy && fixerOf(item.problem));
    if (fixable.length === 0) return { ...EMPTY, root, outcomes: outcomesOf(items, NO_FIXES) };
    const known = new Set(project.files);
    const read = inventories.flatMap((one) => [...one.instructions, ...one.skills, ...one.commands].map((f) => f.path));
    const copy = await copyForFix(
      project,
      [...new Set(read)].filter((path) => !known.has(path)),
    );
    try {
      const check = async (dir: string) => checkProject(await openProject(dir), settings);
      const excluded = new Set<string>();
      const harmful = new Map<string, string[]>();
      let attempt: Attempt = await attemptFixes(copy, check, excluded);
      for (let index = 1; index <= ATTEMPTS; index++) {
        const fresh = newFindings(attempt.baseline, attempt.after, attempt.edits);
        if (fresh.length === 0) break;
        const blamed =
          index === ATTEMPTS ? new Map(attempt.edits.map((edit) => [edit.origin, ["."]])) : blame(fresh, attempt.edits);
        for (const [origin, paths] of blamed) {
          excluded.add(origin);
          harmful.set(origin, paths);
        }
        attempt = await attemptFixes(copy, check, excluded);
      }
      const diff = attempt.edits.length > 0 ? await diffOf(copy.work) : "";
      const reviewable = request.base === undefined ? undefined : await reviewableLines(root, request.base);
      const suggested = suggest(attempt.edits, await readBefore(root, attempt.edits), reviewable);
      if (!request.dryRun && attempt.edits.length > 0) await applyEdits(root, attempt.edits);
      const outcomes = outcomesOf(items, { ...attempt, harmful });
      const written = !request.dryRun && diff !== "";
      return { root, outcomes, diff, changed: pathsOf(attempt.edits), written, ...suggested };
    } finally {
      await copy.remove();
    }
  };
createFixAction.inject = ["config", "cwd"] as const;
export type FixAction = ReturnType<typeof createFixAction>;
