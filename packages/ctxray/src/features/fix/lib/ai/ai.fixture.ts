import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "#entities/harness/index.ts";
import { resolveAutofix } from "#entities/user-config/index.ts";
import type { Autofix, HarnessId } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import { checkProject } from "../findings.ts";
import type { Meter } from "./backend.ts";
import type { Prompt } from "./prompt.ts";
import type { RoundRun } from "./round.ts";
import type { RoundsContext } from "./rounds.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

export const git = (root: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
    cwd: root,
  });

// A committed project with these files, as the fix copy holds it.
export const project = (files: Record<string, string>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-ai-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
};

export const checkerFor = (harness: HarnessId) => async (dir: string) =>
  checkProject(await openProject(dir), {
    harnesses: [harness],
    files: { lint: {}, limits: undefined },
    policies: [],
    differences: false,
  });

// One round of the mock model: the files it writes (null deletes one) and the report it leaves.
export type Step = { writes?: Record<string, string | null>; report?: string };

// The model as a cassette: each round writes into the staged copy what the step says, as a harness would, and
// the files come back as changes. Every prompt it got is kept for the test to read.
export const cassette = (steps: readonly Step[]) => {
  const prompts: Prompt[] = [];
  const run = async (_copy: unknown, prompt: Prompt, round: number): Promise<RoundRun> => {
    prompts.push(prompt);
    const step = steps[round] ?? {};
    const files = new Map<string, Uint8Array | null>();
    for (const [path, text] of Object.entries(step.writes ?? {})) {
      files.set(path, text === null ? null : new TextEncoder().encode(text));
    }
    if (step.report) files.set(".ctxray/fix-report.md", new TextEncoder().encode(step.report));
    return { files, report: step.report ?? "", code: 0, output: "" };
  };
  return { run, prompts };
};

// A meter whose budget is spent once the model had `rounds` prompts.
export const meterAfter = (prompts: readonly Prompt[], rounds = Number.POSITIVE_INFINITY): Meter => ({
  refuse: () => (prompts.length >= rounds ? "spent" : undefined),
  tokens: () => prompts.length * 1000,
  usd: () => undefined,
});

export const contextFor = (
  work: string,
  harness: HarnessId,
  run: RoundsContext["run"],
  autofix: Autofix = {},
  meter: Meter = { refuse: () => undefined, tokens: () => 0, usd: () => undefined },
): RoundsContext => ({
  work,
  check: checkerFor(harness),
  settings: resolveAutofix({ harness, ...autofix }, undefined),
  english: createTranslator("en"),
  harnesses: [harness],
  team: "",
  redact: (text) => text,
  reportFile: ".ctxray/fix-report.md",
  meter,
  run,
});
