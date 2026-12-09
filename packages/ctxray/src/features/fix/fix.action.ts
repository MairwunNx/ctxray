import { realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  applyEdits,
  DEFAULT_HARNESSES,
  findRoot,
  fixerOf,
  openProject,
  ruleOf,
  type Skip,
  type TaggedEdit,
} from "#entities/harness/index.ts";
import type { Config } from "#entities/user-config/index.ts";
import type { FixAi, FixSuggestion, HarnessId, LintRule } from "#shared/contract/index.ts";
import { type Env, inParallel } from "#shared/infra/index.ts";
import { diffSince, headOf } from "./lib/ai/git.ts";
import { fixWithModel } from "./lib/ai/run.ts";
import { aiRulesOf } from "./lib/ai/select.ts";
import { type AiOptions, prepareAi } from "./lib/ai/setup.ts";
import { type Attempt, attemptFixes } from "./lib/attempt.ts";
import { copyForFix } from "./lib/copy.ts";
import { type CheckSettings, checkProject, type Item } from "./lib/findings.ts";
import { type Outcome, outcomesOf } from "./lib/outcomes.ts";
import { reviewableLines, suggest } from "./lib/suggestions.ts";
import { blame, newFindings } from "./lib/verify.ts";

// `base`: the revision a review compares with, so suggestions stay on the lines its diff shows. `ai`: a harness
// fixes what needs the meaning of the text, after the fixes without a model.
export type FixRequest = {
  harnesses?: readonly HarnessId[] | undefined;
  dryRun: boolean;
  base?: string | undefined;
  ai?: AiOptions | undefined;
};

export type FixReport = {
  root: string;
  outcomes: Outcome[];
  diff: string; // the patch, empty when nothing changes
  changed: string[]; // the files the edits touch
  written: boolean;
  suggestions: FixSuggestion[]; // the text edits, as a review suggests them
  unsuggested: string[]; // changed files only the patch carries
  ai?: FixAi | undefined;
  failure?: string | undefined; // the harness that fixes failed: its last words
  broken: { policy: string; harness: HarnessId }[]; // policies a harness breaks once the fixes give it more to read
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

const EMPTY = { diff: "", changed: [], written: false, suggestions: [], unsuggested: [], broken: [] };

// A policy a fix makes a harness break takes the fix back no more: the link that gives Gemini CLI the rules the
// others read is right, and the budget it breaks then was broken for them already. The report names it.
const withoutPolicies = (items: readonly Item[]) => items.filter((item) => !item.policy);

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
  (config: Config, cwd: string, env: Env, self: readonly string[]) =>
  async (request: FixRequest): Promise<FixReport> => {
    const { root } = await findRoot(await realpath(cwd));
    const project = await openProject(root);
    const settings = settingsOf(config, request.harnesses);
    // A config problem of --ai stops the run before anything gets copied.
    const ai = request.ai && (await prepareAi(config, env, cwd, self, request.ai, settings.harnesses));
    const { items, inventories } = await checkProject(project, settings);
    const fixable = items.filter((item: Item) => !item.policy && fixerOf(item.problem));
    const forModel = ai
      ? items.filter((item) => !item.policy && aiRulesOf(ai.settings).has(ruleOf(item.problem.key) as LintRule))
      : [];
    if (fixable.length === 0 && forModel.length === 0) return { ...EMPTY, root, outcomes: outcomesOf(items, NO_FIXES) };
    const known = new Set(project.files);
    const read = inventories.flatMap((one) => [...one.instructions, ...one.skills, ...one.commands].map((f) => f.path));
    const copy = await copyForFix(
      project,
      [...new Set(read)].filter((path) => !known.has(path)),
    );
    try {
      const check = async (dir: string) => checkProject(await openProject(dir), settings);
      const start = await headOf(copy.work);
      const excluded = new Set<string>();
      const harmful = new Map<string, string[]>();
      let attempt: Attempt = await attemptFixes(copy, check, excluded);
      for (let index = 1; index <= ATTEMPTS; index++) {
        const fresh = newFindings(withoutPolicies(attempt.baseline), withoutPolicies(attempt.after), attempt.edits);
        if (fresh.length === 0) break;
        const blamed =
          index === ATTEMPTS ? new Map(attempt.edits.map((edit) => [edit.origin, ["."]])) : blame(fresh, attempt.edits);
        for (const [origin, paths] of blamed) {
          excluded.add(origin);
          harmful.set(origin, paths);
        }
        attempt = await attemptFixes(copy, check, excluded);
      }
      const broken = newFindings(attempt.baseline, attempt.after, attempt.edits).flatMap((item) =>
        item.policy ? [{ policy: item.policy, harness: item.harness }] : [],
      );
      let outcomes = outcomesOf(items, { ...attempt, harmful });
      let edits = attempt.edits;
      let summary: FixAi | undefined;
      let failure: string | undefined;
      if (ai) {
        const model = await fixWithModel(ai, copy, check, items, outcomes, request.dryRun);
        ({ outcomes, ai: summary, failure } = model);
        edits = [...edits, ...model.edits];
      }
      const diff = edits.length > 0 ? await diffSince(copy.work, start) : "";
      const reviewable = request.base === undefined ? undefined : await reviewableLines(root, request.base);
      const suggested = suggest(edits, await readBefore(root, edits), reviewable);
      if (!request.dryRun && edits.length > 0) await applyEdits(root, edits);
      const written = !request.dryRun && diff !== "";
      return { root, outcomes, diff, changed: pathsOf(edits), written, ...suggested, ai: summary, failure, broken };
    } finally {
      await copy.remove();
    }
  };
createFixAction.inject = ["config", "cwd", "env", "self"] as const;
export type FixAction = ReturnType<typeof createFixAction>;
