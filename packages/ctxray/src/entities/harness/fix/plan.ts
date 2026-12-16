import type { LintRule } from "#shared/contract/index.ts";
import type { Problem } from "../inventory.ts";
import { ruleOf } from "../layers/lint-config.ts";
import { FIXERS } from "./fixers.ts";
import { type Edit, type Fixer, findingId, type Skip } from "./model.ts";
import { createOverlay, movedPath } from "./overlay.ts";

// Text first, then names: a file gets its text fixed where it is, then moves with it.
const ORDER: readonly LintRule[] = [
  "encoding",
  "byte-order-mark",
  "hidden-text",
  "loose-frontmatter",
  "unknown-field",
  "rule-field",
  "duplicate-text",
  "hook-script",
  "mcp-command",
  "legacy-cursorrules",
  "misnamed-file",
  "letter-case",
  "skill-depth",
  "harness-differences",
];

export const fixerOf = (problem: Problem): Fixer | undefined => {
  const rule = ruleOf(problem.key);
  const entry = rule === undefined ? undefined : FIXERS[rule];
  return entry !== undefined && "fix" in entry && (entry.only?.(problem) ?? true) ? entry : undefined;
};

// Every file the fixes of these findings read.
export const filesToRead = (problems: readonly Problem[]): string[] => [
  ...new Set(problems.flatMap((problem) => [problem.path, ...(fixerOf(problem)?.reads?.(problem) ?? [])])),
];

// An edit and the finding it fixes, so a fix that does harm can be taken back alone.
export type TaggedEdit = Edit & { origin: string };
export type Plan = { edits: TaggedEdit[]; skipped: Map<string, Skip> };

const same = (a: Uint8Array | undefined, b: Uint8Array) =>
  a !== undefined && a.length === b.length && a.every((byte, index) => byte === b[index]);

const rank = (problem: Problem) => ORDER.indexOf(ruleOf(problem.key) as LintRule);

// Runs the fix of every finding that has one, each over the files as the fixes before it left them. A finding
// several harnesses report gets fixed once, and a write that changes nothing drops out.
export const planFixes = (
  problems: readonly Problem[],
  files: readonly string[],
  contents: ReadonlyMap<string, Uint8Array>,
  links: readonly string[] = [],
): Plan => {
  const overlay = createOverlay(files, contents, links);
  const unique = new Map(
    problems
      .filter((problem) => fixerOf(problem))
      .map((problem) => [`${findingId(problem)}\0${problem.line}`, problem]),
  );
  const edits: TaggedEdit[] = [];
  const skipped = new Map<string, Skip>();
  const moves: { from: string; to: string }[] = [];
  for (const problem of [...unique.values()].sort((a, b) => rank(a) - rank(b))) {
    const origin = findingId(problem);
    const result = (fixerOf(problem) as Fixer).fix({ ...problem, path: movedPath(problem.path, moves) }, overlay);
    if ("skip" in result) {
      skipped.set(origin, result);
      continue;
    }
    for (const edit of result.edits) {
      if (edit.kind === "write" && same(overlay.bytes(edit.path), edit.bytes)) continue;
      overlay.apply(edit);
      if (edit.kind === "move") moves.push(edit);
      edits.push({ ...edit, origin });
    }
  }
  return { edits, skipped };
};
