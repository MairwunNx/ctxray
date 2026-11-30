import { expect, test } from "bun:test";
import { counterFor, countTokens, type ModelFamily, rememberTokens } from "./count.ts";

const TEXTS = [
  "",
  "Use Kotlin. Keep functions small.",
  "Используйте Kotlin.\n- короткие функции",
  '{ "a": [1, 2, 3] }',
];

// A remembered count is the count: the first call and every later one agree, for every family.
test.each<ModelFamily>(["anthropic", "google", "other"])("%s counts a text the same every time", (family) => {
  const first = TEXTS.map((text) => counterFor(family).count(text));
  expect(TEXTS.map((text) => counterFor(family).count(text))).toEqual(first);
  expect(first[0]).toBe(0);
});

test("other models count with o200k, remembered or not", () => {
  expect(TEXTS.map((text) => counterFor("other").count(text))).toEqual(TEXTS.map(countTokens));
});

// cache.tokens: 0 keeps no count, a tiny limit drops what doesn't fit, and the counts stay right.
test.each([0, 0.00001, 32])("counts stay right with cache.tokens %p", (megabytes) => {
  rememberTokens(megabytes);
  const counts = [...TEXTS, ...TEXTS].map((text) => counterFor("other").count(text));
  rememberTokens(32);
  expect(counts).toEqual([...TEXTS, ...TEXTS].map(countTokens));
});
