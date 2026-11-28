import { expect, test } from "bun:test";
import { createTranslator } from "#shared/i18n/index.ts";
import { toPlain } from "#shared/render/index.ts";
import type { Problem } from "../inventory.ts";
import { ruleDocsView, rulesOf, ruleUrl } from "./rule-docs.ts";

const problem = (key: Problem["key"], path = "CLAUDE.md"): Problem => ({ severity: "warning", key, path, params: {} });

test.each([
  ["en", "broken-link", "https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#broken-link"],
  ["ru", "broken-link", "https://github.com/MairwunNx/ctxray/wiki/Lint-Rules-RU#broken-link"],
  ["en", "secret", "https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#secret"],
  ["ru", "harness-differences", "https://github.com/MairwunNx/ctxray/wiki/Lint-Rules-RU#harness-differences"],
])("%s: %s leads to its wiki section", (lang, rule, url) => {
  expect(ruleUrl(rule, createTranslator(lang))).toBe(url);
});

test.each([
  ["no findings", [], []],
  ["one check", [problem("lint.brokenLink")], ["broken-link"]],
  [
    "once per check, in order",
    [problem("lint.secret"), problem("lint.brokenLink"), problem("lint.secret")],
    ["secret", "broken-link"],
  ],
  ["several messages of one check", [problem("lint.globEmpty"), problem("lint.globOutside")], ["bad-glob"]],
  ["a finding without a check", [problem("inspect.nothing")], []],
])("rulesOf: %s", (_, problems, rules) => {
  expect(rulesOf(problems)).toEqual(rules);
});

test("the view lists each check with its page under a title", () => {
  const t = createTranslator("en");
  const lines = toPlain(ruleDocsView([problem("lint.secret"), problem("lint.brokenLink")], t, " "));
  expect(lines.trimEnd().split("\n")).toEqual([
    " What each check means and how to fix it:",
    "   secret       https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#secret",
    "   broken-link  https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#broken-link",
  ]);
});

test("no findings, no view", () => {
  expect(ruleDocsView([], createTranslator("en"), " ")).toEqual([]);
});
