import { expect, test } from "bun:test";
import { problem } from "#entities/harness/index.ts";
import { resolveAutofix } from "#entities/user-config/index.ts";
import type { Autofix } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import type { Item } from "../findings.ts";
import { selectTargets } from "./select.ts";

const item = (
  key: Parameters<typeof problem>[0],
  path: string,
  severity: "error" | "warning" = "warning",
  extra: Partial<Item> = {},
): Item => ({
  harness: "claude-code",
  problem: problem(key, severity, path, { target: "x.md" }, 3),
  ...extra,
});
const english = createTranslator("en");
const select = (items: Item[], autofix: Autofix = {}) =>
  selectTargets(items, resolveAutofix(autofix, undefined), english);

test.each<[string, Item[], Autofix, string[]]>([
  ["a check a model fixes", [item("lint.brokenLink", "CLAUDE.md")], {}, ["CLAUDE.md broken-link"]],
  ["none of L2", [item("lint.brokenLink", "", "error", { policy: "size" })], {}, []],
  ["no check without a model's fix", [item("lint.hiddenText", "CLAUDE.md")], {}, []],
  [
    "only the checks the config names",
    [item("lint.brokenLink", "CLAUDE.md"), item("lint.importMissing", "CLAUDE.md")],
    { rules: ["import-missing"] },
    ["CLAUDE.md import-missing"],
  ],
  ["never a file with a secret", [item("lint.brokenLink", "CLAUDE.md"), item("lint.secret", "CLAUDE.md")], {}, []],
  [
    "errors first",
    [item("lint.brokenLink", "A.md"), item("lint.importMissing", "B.md", "error")],
    {},
    ["B.md import-missing", "A.md broken-link"],
  ],
  [
    "one finding once, whichever harnesses report it",
    [item("lint.brokenLink", "AGENTS.md"), { ...item("lint.brokenLink", "AGENTS.md"), harness: "codex" }],
    {},
    ["AGENTS.md broken-link"],
  ],
  [
    "at most maxFindings",
    [item("lint.brokenLink", "A.md"), item("lint.brokenLink", "B.md")],
    { maxFindings: 1 },
    ["A.md broken-link"],
  ],
])("%s", (_, items, autofix, expected) => {
  const { targets } = select(items, autofix);
  expect(targets.map((target) => `${target.path} ${target.rule}`)).toEqual(expected);
  expect(targets.map((target) => target.id)).toEqual(expected.map((_, index) => `F${index + 1}`));
});

test("a file with a secret is locked, and the findings past maxFindings wait for the next run", () => {
  const selection = select(
    [item("lint.secret", ".claude/settings.json"), item("lint.brokenLink", "A.md"), item("lint.brokenLink", "B.md")],
    { maxFindings: 1 },
  );
  expect(selection.locked).toEqual([".claude/settings.json"]);
  expect(selection.over.size).toBe(1);
});
