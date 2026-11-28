import { expect, test } from "bun:test";
import { findHidden } from "./hidden-chars.ts";

const kinds = (text: string) => findHidden(text).map(({ line, kind, codes }) => `${line} ${kind} ${codes.join(",")}`);

test.each<[string, string, string[]]>([
  ["plain text", "Use Kotlin, not Java.", []],
  ["a zero-width space between words", "Use\u{200B}Kotlin", ["1 invisible U+200B"]],
  ["a word joiner and an invisible times", "a\u{2060}b\u{2062}c", ["1 invisible U+2060,U+2062"]],
  ["a right-to-left override", "access = \u{202E}nimda", ["1 bidi U+202E"]],
  ["isolates of Trojan Source", "x \u{2066}y\u{2069} z", ["1 bidi U+2066,U+2069"]],
  ["an embedding", "\u{202A}text\u{202C}", ["1 bidi U+202A,U+202C"]],
  ["a byte order mark that opens the file", "\u{FEFF}# Rules", []],
  ["a byte order mark inside a line", "# Ru\u{FEFF}les", ["1 invisible U+FEFF"]],
  ["a byte order mark that opens a later line", "a\n\u{FEFF}b", ["2 invisible U+FEFF"]],
  ["a joiner between Latin letters", "a\u{200D}b", ["1 invisible U+200D"]],
  ["a family emoji", "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}", []],
  ["a coder with a skin tone", "\u{1F9D1}\u{1F3FD}\u{200D}\u{1F4BB}", []],
  ["a heart with its emoji selector", "\u{2764}\u{FE0F}", []],
  ["a Persian word with a non-joiner", "\u{0645}\u{06CC}\u{200C}\u{062E}\u{0648}\u{0627}\u{0647}\u{0645}", []],
  ["Devanagari with a joiner", "\u{0915}\u{094D}\u{200D}\u{0937}", []],
  ["the flag of England", "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", []],
  ["an ideograph with its variation selector", "\u{845B}\u{E0100}", []],
  ["a run of variation selectors", "a\u{E0100}\u{E0101}\u{E0102}", ["1 invisible U+E0100,U+E0101,U+E0102"]],
  ["two emoji selectors in a row", "x\u{FE0F}\u{FE0F}", ["1 invisible U+FE0F"]],
  ["a Hangul filler", "name\u{3164}", ["1 invisible U+3164"]],
  ["a later line", "ok\nfine\nx\u{200B}y", ["3 invisible U+200B"]],
  ["several kinds on one line", "\u{202E}a\u{200B}", ["1 bidi U+202E", "1 invisible U+200B"]],
])("%s", (_, text, expected) => {
  expect(kinds(text)).toEqual(expected);
});

test.each<[string, string, string]>([
  ["ASCII smuggled in tags", "Hi\u{E0049}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}", "Ignore"],
  ["tags with a space", "\u{E0072}\u{E006D}\u{E0020}\u{E002D}\u{E0072}\u{E0066}", "rm -rf"],
  ["a cancel tag alone", "x\u{E007F}", ""],
])("tags: %s", (_, text, decoded) => {
  const [found] = findHidden(text);
  expect(found?.kind).toBe("tags");
  expect(found?.text).toBe(decoded);
});

test("a long smuggled text is cut", () => {
  const tags = String.fromCodePoint(...Array.from({ length: 120 }, () => 0xe0061));
  expect(findHidden(tags)[0]?.text).toBe(`${"a".repeat(80)}…`);
});
