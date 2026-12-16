import { $ } from "bun";
import type { TaggedEdit } from "#entities/harness/index.ts";
import type { FixSuggestion } from "#shared/contract/index.ts";

const block = (path: string, from: number, to: number, lines: string[]): FixSuggestion => ({
  path,
  startLine: from + 1,
  line: to,
  replacement: lines.map((line) => `${line.replace(/\r$/, "")}\n`).join(""),
});

// The smallest blocks of lines that differ, as a review suggests them: lines of the file as it is now, replaced.
// Fixes that replace lines one for one give a block each, so lines no fix touched stay out of every suggestion:
// a review takes a suggestion only on lines the change added. An insertion takes the line before it along, since
// a suggestion replaces at least one line.
export const suggestionsOf = (path: string, before: string, after: string): FixSuggestion[] => {
  const [old, next] = [before.split("\n"), after.split("\n")];
  if (before === after || old.at(-1) !== "" || next.at(-1) !== "") return [];
  old.pop();
  next.pop();
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (
    end < old.length - start &&
    end < next.length - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++;
  if (start === old.length - end) {
    if (start > 0) start--;
    else if (end > 0) end--;
    else return [];
  }
  const replaced = next.slice(start, next.length - end);
  if (replaced.length !== old.length - end - start) return [block(path, start, old.length - end, replaced)];
  const blocks: FixSuggestion[] = [];
  for (let line = start; line < old.length - end; line++) {
    if (old[line] === next[line]) continue;
    let to = line;
    while (to + 1 < old.length - end && old[to + 1] !== next[to + 1]) to++;
    blocks.push(block(path, line, to + 1, next.slice(line, to + 1)));
    line = to;
  }
  return blocks;
};

const strict = (bytes: Uint8Array) => {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.startsWith("\u{FEFF}") ? undefined : text;
  } catch {
    return undefined;
  }
};

// The lines a pull request adds against `base`: GitHub and GitLab both take a suggestion there without the
// old file's line numbers.
export const reviewableLines = async (root: string, base: string): Promise<Map<string, [number, number][]>> => {
  const diff = await $`git diff -U0 --no-color --no-ext-diff ${`${base}...HEAD`}`.cwd(root).quiet().nothrow().text();
  const ranges = new Map<string, [number, number][]>();
  let path = "";
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) path = line.replace(/^\+\+\+ (b\/)?/, "");
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk) continue;
    const [from, count] = [Number(hunk[1]), Number(hunk[2] ?? "1")];
    if (count > 0) ranges.set(path, [...(ranges.get(path) ?? []), [from, from + count - 1]]);
  }
  return ranges;
};

export type Suggested = { suggestions: FixSuggestion[]; unsuggested: string[] };

// Text edits become suggestions. A move, a mode, a file that isn't plain UTF-8, and lines outside the review's
// diff stay for the patch.
export const suggest = (
  edits: readonly TaggedEdit[],
  before: ReadonlyMap<string, Uint8Array>,
  reviewable?: ReadonlyMap<string, [number, number][]>,
): Suggested => {
  const moved = new Set(edits.flatMap((edit) => (edit.kind === "move" ? [edit.from, edit.to] : [])));
  const last = new Map<string, Uint8Array>();
  const unsuggested = new Set<string>();
  for (const edit of edits) {
    if (edit.kind === "write" && !moved.has(edit.path)) last.set(edit.path, edit.bytes);
    else unsuggested.add(edit.kind === "move" ? edit.to : edit.path);
  }
  const suggestions: FixSuggestion[] = [];
  for (const [path, bytes] of last) {
    const [old, next] = [before.get(path), bytes];
    const blocks =
      old && strict(old) !== undefined && strict(next) !== undefined
        ? suggestionsOf(path, strict(old) as string, strict(next) as string)
        : [];
    const inside = (one: FixSuggestion) =>
      (reviewable?.get(path) ?? []).some(([from, to]) => one.startLine >= from && one.line <= to);
    // A file goes whole: as suggestions, or to the patch.
    if (blocks.length > 0 && (!reviewable || blocks.every(inside))) suggestions.push(...blocks);
    else unsuggested.add(path);
  }
  return { suggestions, unsuggested: [...unsuggested] };
};
