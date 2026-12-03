import { expect, test } from "bun:test";
import { compareRows, differs } from "./compare.ts";
import type { Piece } from "./pieces.ts";

const piece = (component: Piece["component"], label: string, tokens: number, builtin?: boolean): Piece => ({
  component,
  key: `${component}:${label}`,
  label,
  tokens,
  builtin,
});

const columns = [
  {
    harness: "claude-code",
    pieces: [
      piece("rules", "CLAUDE.md", 300),
      piece("skills", "refunds", 30),
      piece("system", "intro", 900),
      piece("skills", "loop", 50, true),
    ],
  },
  {
    harness: "codex",
    pieces: [piece("rules", "AGENTS.md", 280), piece("skills", "refunds", 28), piece("system", "intro", 700)],
  },
];

test("a total per component, then each piece the project decides, with a hole where a harness lacks it", () => {
  expect(compareRows(columns).map((row) => [row.label, row.total, row.tokens])).toEqual([
    ["rules", true, [300, 280]],
    ["CLAUDE.md", false, [300, undefined]],
    ["AGENTS.md", false, [undefined, 280]],
    ["skills", true, [80, 28]],
    ["refunds", false, [30, 28]],
    ["system", true, [900, 700]],
  ]);
});

test.each([
  [{ total: true, tokens: [1, 2] }, true],
  [{ total: false, tokens: [1, undefined] }, true],
  [{ total: false, tokens: [1, 2] }, false],
])("differs: %o is %p", (row, expected) => {
  expect(differs({ component: "rules", key: "k", label: "k", ...row })).toBe(expected);
});
