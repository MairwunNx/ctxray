import { expect, test } from "bun:test";
import { dropBlockComments, htmlComments } from "./comments.ts";

const FILE = [
  "# Notes", // 1
  "", // 2
  "<!-- block -->", // 3
  "", // 4
  "Text <!-- inline --> more.", // 5
  "<!-- two", // 6
  "lines -->", // 7
  "```md", // 8
  "<!-- in a fence -->", // 9
  "```", // 10
  "  <!-- indented block -->", // 11
  "Use `<!-- span -->` here.", // 12
  "<!-- block --> and text", // 13
].join("\n");

test("finds block and inline comments outside code", () => {
  expect(htmlComments(FILE).map(({ line, block }) => `${line} ${block ? "block" : "inline"}`)).toEqual([
    "3 block",
    "5 inline",
    "6 block",
    "11 block",
    "13 block",
  ]);
});

test.each<[string, string, string]>([
  ["a block comment goes with the blank lines after it", "# A\n\n<!-- note -->\n\nText.\n", "# A\n\nText.\n"],
  ["a block over lines goes", "A\n<!-- one\ntwo -->\nB", "A\nB"],
  ["an inline comment stays", "Text <!-- note --> more.", "Text <!-- note --> more."],
  ["a comment in a fence stays", "```\n<!-- code -->\n```", "```\n<!-- code -->\n```"],
  ["text after a block comment stays", "<!-- note --> tail", " tail"],
  ["no comments, same text", "# Rules\n", "# Rules\n"],
])("dropBlockComments: %s", (_, text, expected) => {
  expect(dropBlockComments(text)).toBe(expected);
});
