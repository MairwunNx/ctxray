import type { Report } from "#shared/contract/index.ts";
import type { Part, Piece } from "./pieces.ts";

type Coverage = Report["coverage"][number];
export const MARKS = ["untested", "dead", "noPrompts"] as const;
export type Mark = (typeof MARKS)[number];
export type Row = Piece & { marks: Mark[] };
export type Group = { component: Part; tokens: number; rows: Row[] };

// What the reader can change comes first: the harness's own prompt and tools last.
export const ORDER: readonly Part[] = ["rules", "skills", "mcp", "commands", "system", "tools", "framing", "messages"];

// Coverage names files from the project root, a captured loadout from the fixture's: the end of the path decides.
const same = (path: string, piece: string | undefined) =>
  piece !== undefined && piece !== "" && (path === piece || path.endsWith(`/${piece}`));

const marksOf = (coverage: Coverage | undefined, path: string | undefined): Mark[] =>
  coverage ? MARKS.filter((mark) => coverage[mark].some((one) => same(one, path))) : [];

// The pieces by component, largest first, each with what coverage says about its file. Files coverage knows
// that this loadout doesn't hold come apart: rules that load later, skills nothing listed.
export const groupsOf = (pieces: readonly Piece[], coverage?: Coverage) => {
  const groups: Group[] = ORDER.map((component) => {
    const rows = pieces
      .filter((piece) => piece.component === component)
      .map((piece) => ({ ...piece, marks: marksOf(coverage, piece.path) }))
      .toSorted((a, b) => b.tokens - a.tokens);
    return { component, tokens: rows.reduce((sum, row) => sum + row.tokens, 0), rows };
  }).filter((group) => group.rows.length > 0);
  const known = coverage ? [...new Set(MARKS.flatMap((mark) => coverage[mark]))] : [];
  const outside = known
    .filter((path) => !pieces.some((piece) => same(path, piece.path)))
    .map((path) => ({ path, marks: MARKS.filter((mark) => coverage?.[mark].includes(path)) }));
  return { groups, outside };
};

// Rows that carry the mark, or all of them.
export const withMark = <T extends { marks: Mark[] }>(rows: readonly T[], mark: Mark | undefined) =>
  mark === undefined ? [...rows] : rows.filter((row) => row.marks.includes(mark));
