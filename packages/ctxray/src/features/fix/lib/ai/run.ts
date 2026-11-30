import { join } from "node:path";
import { openProject, type Project, type TaggedEdit } from "#entities/harness/index.ts";
import type { FixAi } from "#shared/contract/index.ts";
import type { Checked, Item } from "../findings.ts";
import type { Outcome } from "../outcomes.ts";
import { estimate } from "./estimate.ts";
import { changedSince } from "./git.ts";
import { plannedForModel, withModel } from "./outcomes.ts";
import { buildPrompt } from "./prompt.ts";
import { runRounds } from "./rounds.ts";
import { aiRulesOf, selectTargets } from "./select.ts";
import { openRounds, type PreparedAi, REPORT_FILE } from "./setup.ts";

// `failure`: the harness's own last words when it failed, redacted.
export type ModelFixes = { edits: TaggedEdit[]; outcomes: Outcome[]; ai: FixAi; failure?: string };

// --dry-run: the prompt of the first round and what the run might cost, with nothing launched.
const plan = async (
  ai: PreparedAi,
  work: string,
  checked: Checked,
  outcomes: readonly Outcome[],
): Promise<ModelFixes> => {
  const selection = selectTargets(checked.items, ai.settings, ai.english);
  if (selection.targets.length === 0) return { edits: [], outcomes: [...outcomes], ai: summary(ai) };
  const prompt = buildPrompt({
    ...ai,
    harnesses: ai.titles,
    targets: selection.targets,
    locked: selection.locked,
    reportFile: REPORT_FILE,
  });
  const paths = selection.targets.map((target) => target.path);
  return {
    edits: [],
    outcomes: plannedForModel(outcomes, new Set(selection.ids.values())),
    ai: {
      ...summary(ai),
      prompt: ai.redact([prompt.system, prompt.prompt].filter((part) => part !== "").join("\n\n")),
      estimate: await estimate(work, prompt, paths, ai.settings, ai.model, ai.config.prices),
    },
  };
};

const summary = (ai: PreparedAi): FixAi => ({ harness: ai.harness, model: ai.model, backend: ai.backend.kind });

// The model's part of a fix: rounds in the copy, on top of the fixes without a model. The changes it keeps become
// writes, one per file, for the working tree.
export const fixWithModel = async (
  ai: PreparedAi,
  copy: { work: string },
  check: (dir: string) => Promise<Checked>,
  items: readonly Item[],
  outcomes: readonly Outcome[],
  dryRun: boolean,
): Promise<ModelFixes> => {
  if (dryRun) return plan(ai, copy.work, await check(copy.work), outcomes);
  const project: Project = await openProject(copy.work);
  const opened = await openRounds(ai, project);
  const rounds = await runRounds({
    ...ai,
    work: copy.work,
    check,
    harnesses: ai.titles,
    reportFile: REPORT_FILE,
    meter: ai.backend.meter,
    run: opened.run,
  }).finally(opened.close);
  const after = await check(copy.work);
  const paths = await changedSince(copy.work, rounds.start);
  const edits: TaggedEdit[] = [];
  for (const path of paths) {
    const file = Bun.file(join(copy.work, path));
    if (await file.exists()) edits.push({ kind: "write", path, bytes: await file.bytes(), origin: "ai" });
  }
  const usd = ai.backend.meter.usd();
  return {
    edits,
    outcomes: withModel(outcomes, items, after.items, aiRulesOf(ai.settings), rounds),
    ai: {
      ...summary(ai),
      rounds: rounds.rounds,
      tokens: ai.backend.meter.tokens(),
      ...(usd !== undefined && ai.backend.kind === "real" && { usd }),
      stopped: rounds.stopped,
    },
    ...(rounds.stopped === "failed" && { failure: rounds.output }),
  };
};
