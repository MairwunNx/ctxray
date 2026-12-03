import { ORDER } from "./groups.ts";
import type { Part, Piece } from "./pieces.ts";

export type Column = { harness: string; pieces: readonly Piece[] };
// A component's total, or one piece, on every harness: undefined where the harness has none.
export type CompareRow = {
  component: Part;
  key: string;
  label: string;
  total: boolean;
  tokens: (number | undefined)[];
};

// Pieces the project decides: the harness's prompt and tools differ anyway and show only as totals.
const OWN: readonly Part[] = ["rules", "skills", "mcp"];

export const compareRows = (columns: readonly Column[]): CompareRow[] =>
  ORDER.flatMap((component) => {
    const of = (column: Column) => column.pieces.filter((piece) => piece.component === component);
    if (columns.every((column) => of(column).length === 0)) return [];
    const total: CompareRow = {
      component,
      key: component,
      label: component,
      total: true,
      tokens: columns.map((column) => of(column).reduce((sum, piece) => sum + piece.tokens, 0)),
    };
    if (!OWN.includes(component)) return [total];
    const labels = new Map<string, string>();
    for (const piece of columns.flatMap((column) => of(column).filter((one) => !one.builtin)))
      labels.set(piece.key, piece.label);
    const items = [...labels].map(([key, label]) => ({
      component,
      key,
      label,
      total: false,
      tokens: columns.map((column) => of(column).find((piece) => piece.key === key)?.tokens),
    }));
    const size = (row: CompareRow) => Math.max(...row.tokens.map((value) => value ?? 0));
    return [total, ...items.toSorted((a, b) => size(b) - size(a))];
  });

// A piece some harnesses get and others don't. Totals always differ a little, so they always stay.
export const differs = (row: CompareRow) =>
  row.total || row.tokens.some((value) => value === undefined) !== row.tokens.every((value) => value === undefined);
