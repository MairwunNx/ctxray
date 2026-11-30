import { movedPath, type TaggedEdit } from "#entities/harness/index.ts";
import { type Item, itemId } from "./findings.ts";

const movesOf = (edits: readonly TaggedEdit[]) =>
  edits.flatMap((edit) => (edit.kind === "move" ? [{ from: edit.from, to: edit.to }] : []));

// A finding under the name its file has after the moves.
const keyOf = (item: Item, moves: ReturnType<typeof movesOf>) =>
  `${item.harness}\0${itemId({ ...item, problem: { ...item.problem, path: movedPath(item.problem.path, moves) } })}`;

const counted = (items: readonly Item[], moves: ReturnType<typeof movesOf>) => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item, moves), (counts.get(keyOf(item, moves)) ?? 0) + 1);
  return counts;
};

// The kind of finding and its file, whatever its words say: a harness difference that now names one more
// harness reading the file is no new finding.
const kindOf = (item: Item, moves: ReturnType<typeof movesOf>) =>
  JSON.stringify([item.harness, item.policy ?? "", item.problem.key, movedPath(item.problem.path, moves)]);

// What the check finds after the fixes and didn't before: the fixes must bring none of it.
export const newFindings = (
  baseline: readonly Item[],
  after: readonly Item[],
  edits: readonly TaggedEdit[],
): Item[] => {
  const moves = movesOf(edits);
  const before = new Map<string, number>();
  for (const item of baseline) before.set(kindOf(item, moves), (before.get(kindOf(item, moves)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return after.filter((item) => {
    const key = kindOf(item, []);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return (seen.get(key) ?? 0) > (before.get(key) ?? 0);
  });
};

// How many times the check still finds each finding after the fixes, by its id and its new path.
export const remaining = (after: readonly Item[]): Map<string, number> => counted(after, []);

export const stillFound = (item: Item, left: ReadonlyMap<string, number>, edits: readonly TaggedEdit[]) =>
  (left.get(keyOf(item, movesOf(edits))) ?? 0) > 0;

const touches = (edit: TaggedEdit, path: string) =>
  (edit.kind === "move" ? [edit.from, edit.to] : [edit.path]).some(
    (one) => path !== "" && (one === path || one.startsWith(`${path}/`) || path.startsWith(`${one}/`)),
  );

// The fixes behind the new findings, with the files the findings are about. A new finding no edit touched,
// like a harness difference elsewhere, puts the blame on the moves, the edits that change what a harness reads,
// or on every fix when there are none.
export const blame = (fresh: readonly Item[], edits: readonly TaggedEdit[]): Map<string, string[]> => {
  const blamed = new Map<string, string[]>();
  const add = (origin: string, path: string) =>
    blamed.set(origin, [...new Set([...(blamed.get(origin) ?? []), path || "."])]);
  for (const item of fresh) {
    const path = item.problem.path;
    const touching = edits.filter((edit) => touches(edit, path));
    const suspects = touching.length > 0 ? touching : edits.filter((edit) => edit.kind === "move");
    for (const edit of suspects.length > 0 ? suspects : edits) add(edit.origin, path);
  }
  return blamed;
};
