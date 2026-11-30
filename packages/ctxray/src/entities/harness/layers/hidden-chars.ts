// Characters a reader never sees and a model reads as text: Trojan Source bidi controls, the tag characters
// of ASCII smuggling, and zero-width ones. Every harness sends them on as they are (spike, 2026-11-28).
export type HiddenKind = "bidi" | "tags" | "invisible";
export type Hidden = { line: number; kind: HiddenKind; codes: string[]; text?: string };

const BIDI = /[\u{202A}-\u{202E}\u{2066}-\u{2069}]/u;
const INVISIBLE = new Set([
  0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff, 0x180e, 0x3164, 0x115f, 0x1160, 0xffa0,
]);
const BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;
const PICTOGRAPH = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u{FE0F})$/u;
const LETTER = /[\p{L}\p{M}]/u;
const LATIN = /[\p{Script=Latin}\p{ASCII}]/u;
const HAN = /\p{Script=Han}/u;

const isTag = (cp: number) => cp >= 0xe0000 && cp <= 0xe007f;
const isSelector = (cp: number) => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
const code = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

// ZWJ in an emoji sequence and ZWJ or ZWNJ between letters of Persian, Arabic, or Indic scripts do a job.
const joins = (cp: number, before = "", after = "") =>
  (cp === 0x200d && PICTOGRAPH.test(before) && PICTOGRAPH.test(after)) ||
  ((cp === 0x200c || cp === 0x200d) &&
    LETTER.test(before) &&
    LETTER.test(after) &&
    !LATIN.test(before) &&
    !LATIN.test(after));

// One variation selector picks a glyph: FE0F an emoji, a supplement one an ideograph. A run of them hides bytes.
const selects = (cp: number, before = "") => {
  const previous = before.codePointAt(0) ?? 0;
  if (isSelector(previous)) return false;
  return cp <= 0xfe0f || HAN.test(before);
};

// A flag like England's is a black flag, tag characters, and a cancel tag: that sequence is a picture.
const flagEnd = (chars: readonly string[], start: number) => {
  let end = start + 1;
  const at = (index: number) => chars[index]?.codePointAt(0) ?? 0;
  while (end < chars.length && isTag(at(end)) && at(end) !== CANCEL_TAG) end++;
  return end > start + 1 && at(end) === CANCEL_TAG ? end : start;
};

const decode = (cps: readonly number[]) => {
  const text = String.fromCodePoint(...cps.filter((cp) => cp >= 0xe0020 && cp <= 0xe007e).map((cp) => cp - 0xe0000));
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};

// Where on the line each kind of hidden character sits, by index into its code points.
const flagged = (chars: readonly string[], first: boolean): Record<HiddenKind, number[]> => {
  const found: Record<HiddenKind, number[]> = { bidi: [], tags: [], invisible: [] };
  for (let index = 0; index < chars.length; index++) {
    const cp = chars[index]?.codePointAt(0) ?? 0;
    if (cp === BLACK_FLAG) index = flagEnd(chars, index);
    else if (isTag(cp)) found.tags.push(index);
    else if (BIDI.test(chars[index] ?? "")) found.bidi.push(index);
    else if (INVISIBLE.has(cp)) {
      const bom = cp === 0xfeff && first && index === 0;
      if (!bom && !joins(cp, chars[index - 1], chars[index + 1])) found.invisible.push(index);
    } else if (isSelector(cp) && !selects(cp, chars[index - 1])) found.invisible.push(index);
  }
  return found;
};

const scanLine = (line: string, number: number, first: boolean): Hidden[] => {
  const chars = [...line];
  const at = flagged(chars, first);
  const cpsOf = (indexes: number[]) => indexes.map((index) => chars[index]?.codePointAt(0) ?? 0);
  const found = { bidi: cpsOf(at.bidi), tags: cpsOf(at.tags), invisible: cpsOf(at.invisible) };
  const unique = (cps: number[]) => [...new Set(cps)].map(code);
  const hidden: Hidden[] = [];
  if (found.bidi.length > 0) hidden.push({ line: number, kind: "bidi", codes: unique(found.bidi) });
  if (found.tags.length > 0)
    hidden.push({ line: number, kind: "tags", codes: unique(found.tags), text: decode(found.tags) });
  if (found.invisible.length > 0) hidden.push({ line: number, kind: "invisible", codes: unique(found.invisible) });
  return hidden;
};

// Every line with hidden characters, one finding per kind and line. A byte order mark that opens the file is
// `byte-order-mark`'s business.
export const findHidden = (text: string): Hidden[] =>
  text.split("\n").flatMap((line, index) => scanLine(line, index + 1, index === 0));

// The text without the hidden characters of one kind on one line (from 1): exactly those the check found, so
// a joiner inside an emoji stays.
export const withoutHidden = (text: string, line: number, kind: HiddenKind): string => {
  const lines = text.split("\n");
  const chars = [...(lines[line - 1] ?? "")];
  const drop = new Set(flagged(chars, line === 1)[kind]);
  if (drop.size === 0) return text;
  lines[line - 1] = chars.filter((_, index) => !drop.has(index)).join("");
  return lines.join("\n");
};
