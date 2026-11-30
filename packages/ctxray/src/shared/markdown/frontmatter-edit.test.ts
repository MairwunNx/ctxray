import { expect, test } from "bun:test";
import { quoteLooseFrontmatter, renameFrontmatterKey, setFrontmatterValue } from "./frontmatter-edit.ts";

test.each([
  ["a typo", "---\ndesciption: x\n---\nbody\n", "desciption", "description", "---\ndescription: x\n---\nbody\n"],
  ["CRLF", "---\r\nPaths: a\r\n---\r\n", "Paths", "paths", "---\r\npaths: a\r\n---\r\n"],
  ["a byte order mark", "\u{FEFF}---\nglob: a\n---\n", "glob", "globs", "\u{FEFF}---\nglobs: a\n---\n"],
  ["the body stays", "---\nname: x\n---\nglob: a\n", "glob", "globs", undefined],
  ["no frontmatter", "glob: a\n", "glob", "globs", undefined],
])("renames a key: %s", (_, text, from, to, expected) => {
  expect(renameFrontmatterKey(text, from, to)).toBe(expected);
});

test.each([
  ['"true"', '---\nalwaysApply: "true"\n---\n', "---\nalwaysApply: true\n---\n"],
  ["CRLF", "---\r\nalwaysApply: yes\r\n---\r\n", "---\r\nalwaysApply: true\r\n---\r\n"],
])("sets a value: %s", (_, text, expected) => {
  expect(setFrontmatterValue(text, "alwaysApply", "true")).toBe(expected);
});

test.each([
  [
    "a colon",
    "---\nname: x\ndescription: Use when: deploying\n---\n",
    '---\nname: x\ndescription: "Use when: deploying"\n---\n',
  ],
  [
    "a bracket",
    "---\ndescription: [draft] notes\nname: x: y\n---\n",
    '---\ndescription: "[draft] notes"\nname: "x: y"\n---\n',
  ],
  [
    "a hash the harness reads",
    "---\nname: a: b\ndescription: C# # tips\n---\n",
    '---\nname: "a: b"\ndescription: "C# # tips"\n---\n',
  ],
  ["CRLF and a mark", "\u{FEFF}---\r\nname: a: b\r\n---\r\n", '\u{FEFF}---\r\nname: "a: b"\r\n---\r\n'],
  ["valid YAML already", "---\nname: x\n---\n", undefined],
  ["broken beyond quotes", "---\nname: a: b\n  - : [\n---\n", undefined],
])("quotes loose frontmatter: %s", (_, text, expected) => {
  expect(quoteLooseFrontmatter(text)).toBe(expected);
});
