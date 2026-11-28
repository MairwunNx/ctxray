import { expect, test } from "bun:test";
import type { ReportFailure } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import { failureText } from "./cells.ts";

const failure: ReportFailure = {
  kind: "problems",
  message: "",
  lines: [],
  problems: [
    {
      severity: "warning",
      key: "lint.brokenLink",
      rule: "broken-link",
      path: "CLAUDE.md",
      line: 8,
      params: {},
      message: "The link to a.md leads nowhere",
    },
    { severity: "error", key: "lint.custom", path: "x.md", params: {}, message: "No check" },
  ],
};

test.each([
  [
    "en",
    "CLAUDE.md:8: The link to a.md leads nowhere (broken-link, https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#broken-link)",
  ],
  [
    "ru",
    "CLAUDE.md:8: The link to a.md leads nowhere (broken-link, https://github.com/MairwunNx/ctxray/wiki/Lint-Rules-RU#broken-link)",
  ],
])("plain text in %s names the check and its page", (lang, line) => {
  const t = createTranslator(lang);
  expect(failureText(failure, (key, params) => t(key as never, params))).toEqual([line, "x.md: No check"]);
});

test("Markdown links the check to its page", () => {
  const t = createTranslator("en");
  const [line] = failureText(
    failure,
    (key, params) => t(key as never, params),
    (rule) => `[${rule}](${t("lint.docs", { rule })})`,
  );
  expect(line).toBe(
    "CLAUDE.md:8: The link to a.md leads nowhere ([broken-link](https://github.com/MairwunNx/ctxray/wiki/Lint-Rules#broken-link))",
  );
});
