import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectCopy } from "#entities/harness/index.ts";
import type { AutofixSettings } from "#entities/user-config/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { Checked, Item } from "../findings.ts";
import { newFindings, remaining, stillFound } from "../verify.ts";
import type { Meter } from "./backend.ts";
import { changedSince, commitAll, restore, stageCopy } from "./git.ts";
import { buildPrompt, type Prompt, roundFeedback } from "./prompt.ts";
import type { RoundRun } from "./round.ts";
import { selectTargets } from "./select.ts";
import { takeChanges } from "./take.ts";

export type RoundsContext = {
  work: string; // the fix copy, with the fixes without a model in it
  check: (dir: string) => Promise<Checked>;
  settings: AutofixSettings;
  english: Translate;
  harnesses: readonly string[];
  team: string;
  redact: (text: string) => string;
  reportFile: string;
  meter: Meter;
  run: (copy: ProjectCopy, prompt: Prompt, round: number) => Promise<RoundRun>;
};

// Why a finding the model had is still there: the change that would fix it brought new findings, the model gave
// a reason, or nothing changed.
export type Left = { key: "harm"; paths: string[] } | { key: "said"; text: string } | { key: "still" };

export type RoundsResult = {
  start: string; // the commit before the model
  rounds: number;
  stopped: "done" | "rounds" | "budget" | "failed";
  tried: Set<string>; // the findings the model had, by findingId()
  left: Map<string, Left>; // the latest word on each of them
  over: Set<string>;
  locked: string[];
  output: string; // the harness's own words when it failed, redacted
};

const REPORT = /^\s*(FIXED|LEFT)\s+(F\d+)\s*:?\s*(.*)$/;

// Rounds: the findings → the prompt → the harness on a staged copy → its changes, checked → what's left.
export const runRounds = async (context: RoundsContext): Promise<RoundsResult> => {
  const { settings, work } = context;
  const start = await commitAll(work, "ctxray: fixes without a model");
  const result: RoundsResult = {
    start,
    rounds: 0,
    stopped: "rounds",
    tried: new Set(),
    left: new Map(),
    over: new Set(),
    locked: [],
    output: "",
  };
  let feedback: string | undefined;
  let before = await context.check(work);
  const tried = new Map<string, Item>();
  for (let round = 0; round < settings.maxRounds; round++) {
    if (context.meter.refuse()) {
      result.stopped = "budget";
      break;
    }
    const selection = selectTargets(before.items, settings, context.english);
    Object.assign(result, { over: selection.over, locked: selection.locked });
    if (selection.targets.length === 0) {
      result.stopped = "done";
      break;
    }
    for (const id of selection.ids.values()) result.tried.add(id);
    const prompt = buildPrompt({ ...context, targets: selection.targets, locked: selection.locked, feedback });
    const staged = await stageCopy(work, selection.locked, context.redact, context.reportFile);
    const run = await context
      .run(staged, prompt, round)
      .catch((error: unknown): RoundRun => {
        const output = (error as { output?: unknown }).output;
        return { files: new Map(), report: "", code: -1, output: typeof output === "string" ? output : String(error) };
      })
      .finally(staged.remove);
    result.rounds++;
    for (const line of run.report.split("\n")) {
      const [, word, number = "", text = ""] = REPORT.exec(line) ?? [];
      const id = selection.ids.get(number);
      if (word === "LEFT" && id) result.left.set(id, { key: "said", text: context.redact(text.trim()) });
    }
    const taken = await takeChanges(work, run.files, {
      before,
      check: context.check,
      paths: settings.paths,
      locked: selection.locked,
      skip: context.reportFile,
      english: context.english,
    });
    const left = remaining(taken.after.items);
    const fixed = [...selection.items].filter(([, item]) => !stillFound(item, left, taken.edits)).map(([id]) => id);
    for (const [number, item] of selection.items) {
      const id = selection.ids.get(number) as string;
      const harm = taken.harmful.get(item.problem.path);
      if (harm) result.left.set(id, { key: "harm", paths: harm });
      else if (!fixed.includes(number) && !result.left.has(id)) result.left.set(id, { key: "still" });
    }
    // A harness that changed nothing won't change anything next round either.
    const offered = [...run.files.keys()].filter((path) => path !== context.reportFile);
    if (offered.length === 0) {
      result.stopped = run.code === 0 ? "done" : "failed";
      if (run.code !== 0) result.output = context.redact(run.output);
      break;
    }
    await commitAll(work, `ctxray: round ${round + 1}`);
    before = taken.after;
    feedback = roundFeedback(fixed, taken.notes, selection.targets.length - fixed.length);
    for (const [number, item] of selection.items) tried.set(selection.ids.get(number) as string, item);
  }
  if (result.stopped === "rounds" && context.meter.refuse()) result.stopped = "budget";
  await dropIdle(context, start, tried);
  return result;
};

// A change that fixed nothing goes back, unless it carries a fix elsewhere, like the file a shortened CLAUDE.md
// now links to: taking it back must bring back no finding.
const dropIdle = async (context: RoundsContext, start: string, tried: ReadonlyMap<string, Item>) => {
  const { work } = context;
  const changed = await changedSince(work, start);
  if (changed.length === 0) return;
  const final = await context.check(work);
  const gone = [...tried.values()].filter((item) => !stillFound(item, remaining(final.items), []));
  const idle = changed.filter((path) => !gone.some((item) => item.problem.path === path));
  if (idle.length === 0) return;
  const saved = new Map<string, Uint8Array>();
  for (const path of idle) saved.set(path, await Bun.file(join(work, path)).bytes());
  for (const path of idle) await restore(work, path, start);
  const after = await context.check(work);
  const back = gone.some((item) => stillFound(item, remaining(after.items), []));
  if (back || newFindings(final.items, after.items, []).length > 0) {
    for (const [path, bytes] of saved) await writeFile(join(work, path), bytes);
  }
  await commitAll(work, "ctxray: idle changes");
};
