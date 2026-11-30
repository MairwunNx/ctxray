import { realpath } from "node:fs/promises";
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
import type { HarnessId } from "#shared/contract/index.ts";
import { type Attempt, attemptFixes } from "./lib/attempt.ts";
import { copyForFix, diffOf } from "./lib/copy.ts";
import { type CheckSettings, checkProject, type Item } from "./lib/findings.ts";
import { type Outcome, outcomesOf } from "./lib/outcomes.ts";
import { blame, newFindings } from "./lib/verify.ts";

export type FixRequest = { harnesses?: readonly HarnessId[] | undefined; dryRun: boolean };

export type FixResult = {
  root: string;
  outcomes: Outcome[];
  diff: string; // the patch, empty when nothing changes
  changed: string[]; // the files the edits touch
  written: boolean;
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

const pathsOf = (edits: readonly TaggedEdit[]) => [
  ...new Set(edits.flatMap((edit) => (edit.kind === "move" ? [edit.to] : [edit.path]))),
];

// Fixes go into a copy first. L1 and L2 run there again, and a fix that brings a new finding is taken back
// and the copy fixed anew without it. Only what survives reaches the working tree, and only without --dry-run.
export const createFixAction =
  (config: Config, cwd: string) =>
  async (request: FixRequest): Promise<FixResult> => {
    const { root } = await findRoot(await realpath(cwd));
    const project = await openProject(root);
    const settings = settingsOf(config, request.harnesses);
    const { items, inventories } = await checkProject(project, settings);
    const fixable = items.filter((item: Item) => !item.policy && fixerOf(item.problem));
    if (fixable.length === 0)
      return { root, outcomes: outcomesOf(items, NO_FIXES), diff: "", changed: [], written: false };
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
      if (!request.dryRun && attempt.edits.length > 0) await applyEdits(root, attempt.edits);
      const outcomes = outcomesOf(items, { ...attempt, harmful });
      return { root, outcomes, diff, changed: pathsOf(attempt.edits), written: !request.dryRun && diff !== "" };
    } finally {
      await copy.remove();
    }
  };
createFixAction.inject = ["config", "cwd"] as const;
export type FixAction = ReturnType<typeof createFixAction>;
