import { expect, test } from "bun:test";
import type { TaggedEdit } from "#entities/harness/index.ts";
import { suggest, suggestionOf } from "./suggestions.ts";

const encodeText = (text: string) => new TextEncoder().encode(text);

test.each([
  ["one line changes", "a\nb\nc\n", "a\nB\nc\n", { startLine: 2, line: 2, replacement: "B\n" }],
  [
    "two lines change",
    '---\nglob: x\nalwaysApply: "true"\n---\n',
    "---\nglobs: x\nalwaysApply: true\n---\n",
    { startLine: 2, line: 3, replacement: "globs: x\nalwaysApply: true\n" },
  ],
  ["CRLF", "a\r\nb\r\n", "a\r\nc\r\n", { startLine: 2, line: 2, replacement: "c\n" }],
  ["lines go", "a\nb\nc\nd\n", "@x\n", { startLine: 1, line: 4, replacement: "@x\n" }],
  ["a line comes in on top", "b\n", "a\nb\n", { startLine: 1, line: 1, replacement: "a\nb\n" }],
  ["a line comes in below", "a\n", "a\nb\n", { startLine: 1, line: 1, replacement: "a\nb\n" }],
])("%s", (_, before, after, expected) => {
  expect(suggestionOf("f.md", before, after)).toEqual({ path: "f.md", ...expected });
});

test("no newline at the end leaves it to the patch", () => {
  expect(suggestionOf("f.md", "a", "b")).toBeUndefined();
});

const write = (path: string, text: string): TaggedEdit => ({
  kind: "write",
  path,
  bytes: encodeText(text),
  origin: "",
});
const before = new Map([
  ["a.md", encodeText("x\nhidden\u{200B}\n")],
  ["b.md", new Uint8Array([0xff, 0xfe, 0x61, 0])],
  ["c.md", encodeText("one\n")],
]);

test("moves, modes, and other encodings stay for the patch", () => {
  const edits: TaggedEdit[] = [
    write("a.md", "x\nhidden\n"),
    write("b.md", "a"),
    { kind: "move", from: "c.md", to: "C.md", origin: "" },
    { kind: "chmod", path: "run.sh", origin: "" },
  ];
  const { suggestions, unsuggested } = suggest(edits, before);
  expect(suggestions).toEqual([{ path: "a.md", startLine: 2, line: 2, replacement: "hidden\n" }]);
  expect(unsuggested.sort()).toEqual(["C.md", "b.md", "run.sh"]);
});

test.each([
  ["inside the review's diff", [[1, 5]], 1],
  ["outside it", [[10, 12]], 0],
])("a suggestion %s", (_, ranges, count) => {
  const reviewable = new Map([["a.md", ranges as [number, number][]]]);
  expect(suggest([write("a.md", "x\nhidden\n")], before, reviewable).suggestions).toHaveLength(count);
});
