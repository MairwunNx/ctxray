import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ruleOf, type TaggedEdit } from "#entities/harness/index.ts";
import { gitignoreMatcher } from "#shared/glob/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { Checked, Item } from "../findings.ts";
import { blame, newFindings } from "../verify.ts";
import { restore } from "./git.ts";

const ATTEMPTS = 4;

export type Taken = {
  edits: TaggedEdit[]; // the changes kept, one write per file
  after: Checked; // the checks over the copy with them
  harmful: Map<string, string[]>; // a file taken back, with the files its change brought findings to
  refused: Map<string, "outside" | "deleted" | "locked">; // changes never written
  notes: string[]; // why each change went back, for the model's next round
};

const describe = (item: Item, english: Translate) =>
  `${ruleOf(item.problem.key) ?? item.problem.key} in ${item.problem.path || "the project"}${
    item.problem.line ? ` line ${item.problem.line}` : ""
  }: “${english(item.problem.key, item.problem.params)}”`;

// Writes what the harness changed into the copy, as far as it may: inside the allowed paths, no file deleted,
// no locked file touched. L1 and L2 run again, and the file whose change brought a new finding goes back, until
// none does.
export const takeChanges = async (
  work: string,
  files: ReadonlyMap<string, Uint8Array | null>,
  context: {
    before: Checked;
    check: (dir: string) => Promise<Checked>;
    paths: readonly string[];
    locked: readonly string[];
    skip: string; // the report file
    english: Translate;
  },
): Promise<Taken> => {
  const allowed = gitignoreMatcher(context.paths);
  const refused = new Map<string, "outside" | "deleted" | "locked">();
  let edits: TaggedEdit[] = [];
  for (const [named, bytes] of files) {
    const path = named.replaceAll("\\", "/"); // a harness on Windows may name it with backslashes
    if (path === context.skip || path.startsWith(`${context.skip}/`)) continue;
    if (context.locked.includes(path)) refused.set(path, "locked");
    else if (!allowed(path)) refused.set(path, "outside");
    else if (bytes === null) refused.set(path, "deleted");
    else {
      await mkdir(dirname(join(work, path)), { recursive: true });
      await writeFile(join(work, path), bytes);
      edits.push({ kind: "write", path, bytes, origin: path });
    }
  }
  const notes = [...refused].map(([path, why]) => `the change to ${path}: ${NOTES[why]}`);
  const harmful = new Map<string, string[]>();
  let after = await context.check(work);
  for (let attempt = 1; attempt <= ATTEMPTS && edits.length > 0; attempt++) {
    const fresh = newFindings(context.before.items, after.items, edits);
    if (fresh.length === 0) break;
    const blamed = attempt === ATTEMPTS ? new Map(edits.map((edit) => [edit.origin, ["."]])) : blame(fresh, edits);
    for (const [origin, paths] of blamed) {
      await restore(work, origin);
      harmful.set(origin, paths);
      const brought = fresh.filter((item) => paths.includes(item.problem.path || "."));
      notes.push(
        `the change to ${origin}: it brought ${brought.map((item) => describe(item, context.english)).join("; ") || "new findings"}`,
      );
    }
    edits = edits.filter((edit) => !blamed.has(edit.origin));
    after = await context.check(work);
  }
  return { edits, after, harmful, refused, notes };
};

const NOTES = {
  outside: "the file is outside the allowed paths",
  deleted: "deleting a file is not allowed",
  locked: "the file holds a secret and is locked",
} as const;
