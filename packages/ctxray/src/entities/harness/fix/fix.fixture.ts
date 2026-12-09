import { expect, test } from "bun:test";
import type { MessageKey } from "#shared/i18n/index.ts";
import { type Problem, problem } from "../inventory.ts";
import { decodeText, encodeText } from "./model.ts";
import { createOverlay } from "./overlay.ts";
import { planFixes } from "./plan.ts";

export type Files = Record<string, string | Uint8Array>;
export type Case = [
  name: string,
  files: Files,
  finding: Problem,
  expected: Record<string, string | undefined> | MessageKey,
];

export const BOM = "\u{FEFF}";
export const ZWSP = "\u{200B}";
export const utf16 = (text: string, little: boolean, bom: boolean) => {
  const bytes = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
  if (bom) bytes.set(little ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let index = 0; index < text.length; index++) {
    const [code, at] = [text.charCodeAt(index), (bom ? 2 : 0) + index * 2];
    bytes[at + (little ? 0 : 1)] = code & 0xff;
    bytes[at + (little ? 1 : 0)] = code >> 8;
  }
  return bytes;
};
export const SKILL = ".claude/skills/deploy/SKILL.md";
export const RULE = ".cursor/rules/ts.mdc";
export const p = (key: MessageKey, path: string, params: Problem["params"] = {}, line?: number) =>
  problem(key, "warning", path, params, line);

export const bytesOf = (files: Files) =>
  new Map(Object.entries(files).map(([path, value]) => [path, typeof value === "string" ? encodeText(value) : value]));

// Each case's fix leaves the files it expects, touches no other file, and a second run changes nothing.
export const checkCases = (cases: readonly Case[]) => {
  test.each(cases)("%s", (_, files, finding, expected) => {
    const plan = planFixes([finding], Object.keys(files), bytesOf(files));
    if (typeof expected === "string") {
      expect(plan.edits).toEqual([]);
      expect(plan.skipped.get([...plan.skipped.keys()][0] ?? "")?.skip).toBe(expected);
      return;
    }
    const overlay = createOverlay(Object.keys(files), bytesOf(files));
    for (const edit of plan.edits) overlay.apply(edit);
    for (const [path, text] of Object.entries(expected)) {
      const bytes = overlay.bytes(path);
      expect(bytes === undefined ? undefined : decodeText(bytes)).toBe(text);
    }
    // Every edit belongs to the finding, and the files a fix has no business with stay out of it.
    const touched = plan.edits.flatMap((edit) => (edit.kind === "move" ? [edit.from, edit.to] : [edit.path]));
    const known = [...Object.keys(files), ...Object.keys(expected)];
    for (const path of touched) expect(known.some((file) => file === path || file.startsWith(`${path}/`))).toBe(true);
  });

  // A second run over the fixed files finds nothing left to change.
  test.each(cases.filter(([, , , expected]) => typeof expected !== "string"))(
    "%s, twice, changes nothing",
    (_, files, finding) => {
      const first = planFixes([finding], Object.keys(files), bytesOf(files));
      const overlay = createOverlay(Object.keys(files), bytesOf(files));
      for (const edit of first.edits) overlay.apply(edit);
      const moved = first.edits.find((edit) => edit.kind === "move");
      const path =
        moved?.kind === "move" && finding.path.startsWith(moved.from)
          ? moved.to + finding.path.slice(moved.from.length)
          : finding.path;
      const contents = new Map<string, Uint8Array>();
      const all = [
        ...new Set([
          ...Object.keys(files),
          ...first.edits.flatMap((edit) =>
            edit.kind === "move"
              ? [edit.to]
              : edit.kind === "link"
                ? [edit.path, ...overlay.under(edit.path)]
                : [edit.path],
          ),
        ]),
      ];
      for (const file of all) {
        const bytes = overlay.bytes(file);
        if (bytes) contents.set(file, bytes);
      }
      const second = planFixes([{ ...finding, path }], [...contents.keys()], contents);
      expect(second.edits.filter((edit) => edit.kind !== "chmod")).toEqual([]);
    },
  );
};
