import { describe, expect, test } from "bun:test";
import type { HarnessId, Layer, SkipReason, TestStatus } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import { toPlain } from "#shared/render/index.ts";
import type { CellResult } from "../lib/run.ts";
import type { TestRunResult } from "../test-run.action.ts";
import { matrixView } from "./matrix-view.ts";
import { summaryView } from "./summary-view.ts";
import type { Words } from "./words.ts";

const wordsIn = (lang: string): Words => ({ t: createTranslator(lang), clean: (text) => text, cwd: "/repo" });

const cell = (
  harness: HarnessId,
  status: TestStatus,
  { name = "rules load", layer = "L4", reason }: { name?: string; layer?: Layer; reason?: SkipReason } = {},
): CellResult => ({
  file: "/repo/tests/a.ctxray.ts",
  suites: ["payments"],
  fixture: undefined,
  name,
  key: name,
  layer,
  harness,
  status,
  ...(reason && { reason }),
  ...(reason === "unsupported" && { missing: ["pathRules"] }),
  attempts: 1,
  duration: 1,
});

const lines = (results: CellResult[], lang = "en") => toPlain(matrixView(results, wordsIn(lang))).split("\n");

describe("the matrix", () => {
  test.each<[string, CellResult[], string[]]>([
    [
      "a line per harness, the marks in one column",
      [cell("claude-code", "passed"), cell("codex", "failed")],
      ["    ├─ claude-code  ✓", "    └─ codex        ✗"],
    ],
    [
      "every harness passing with nothing to add takes one line",
      [cell("claude-code", "passed"), cell("codex", "passed")],
      ["    └─ every harness  ✓"],
    ],
    [
      "a pass with warnings keeps a line per harness",
      [{ ...cell("claude-code", "passed"), warnings: 2 }, cell("codex", "passed")],
      ["    ├─ claude-code  ✓ 2 warnings", "    └─ codex        ✓"],
    ],
    [
      "one reason every harness shares shows once",
      [
        cell("claude-code", "skipped", { layer: "L6", reason: "backend" }),
        cell("codex", "skipped", { layer: "L6", reason: "backend" }),
      ],
      ["    └─ every harness  ○ needs --backend replay or real"],
    ],
    [
      "a reason some harnesses share names them once",
      [
        cell("claude-code", "passed", { name: "a" }),
        cell("codex", "passed", { name: "a" }),
        cell("gemini-cli", "passed", { name: "a" }),
        cell("codex", "skipped", { name: "b", reason: "unsupported" }),
        cell("gemini-cli", "skipped", { name: "b", reason: "unsupported" }),
      ],
      ["    └─ codex, gemini-cli  ○ needs pathRules", " │  └─ every harness  ✓"],
    ],
    [
      "different reasons keep a line each",
      [cell("claude-code", "skipped", { reason: "backend" }), cell("codex", "skipped", { reason: "unsupported" })],
      ["    ├─ claude-code  ○ needs --backend replay or real", "    └─ codex        ○ needs pathRules"],
    ],
    [
      "harnesses that end the same share a line, the others keep theirs",
      [
        cell("claude-code", "passed"),
        cell("codex", "skipped", { reason: "unsupported" }),
        cell("gemini-cli", "skipped", { reason: "unsupported" }),
        { ...cell("opencode", "passed"), warnings: 1 },
        cell("cursor-cli", "passed"),
      ],
      [
        "    ├─ claude-code, cursor-cli  ✓",
        "    ├─ codex, gemini-cli  ○ needs pathRules",
        "    └─ opencode  ✓ 1 warning",
      ],
    ],
    [
      "tests hang off their group, harnesses off their test, the names past the widest badge",
      [
        cell("claude-code", "passed", { name: "a", layer: "L5" }),
        cell("codex", "failed", { name: "a", layer: "L5" }),
        cell("claude-code", "passed", { name: "b" }),
      ],
      [
        " payments",
        " ├─ L5 wire       a",
        " │  ├─ claude-code  ✓",
        " │  └─ codex        ✗",
        " └─ L4 assemble   b",
        "    └─ claude-code  ✓",
      ],
    ],
  ])("%s", (_, results, expected) => {
    const shown = lines(results);
    for (const line of expected) expect(shown).toContain(line);
  });

  test("Russian says “every harness” in Russian", () => {
    const skipped = (harness: HarnessId) => cell(harness, "skipped", { reason: "backend" });
    expect(lines([skipped("claude-code"), skipped("codex")], "ru")).toContain(
      "    └─ все харнессы  ○ нужен --backend replay или real",
    );
  });
});

const run = (results: CellResult[], broken = 0): TestRunResult =>
  ({
    cwd: "/repo",
    files: ["/repo/tests/a.ctxray.ts"],
    broken: Array.from({ length: broken }, () => ({ file: "/repo/tests/b.ctxray.ts" })),
    results,
    snapshots: { written: 0, updated: 0 },
    spend: undefined,
    cassettes: 0,
    unrecorded: 0,
    unchecked: 0,
    base: undefined,
    baseline: undefined,
    installed: undefined,
    duration: 1500,
  }) as unknown as TestRunResult;

const summary = (result: TestRunResult, lang = "en") =>
  toPlain(summaryView(result, wordsIn(lang), "0.1.0")).split("\n");

const at = (layer: Layer, status: TestStatus, reason?: SkipReason) =>
  cell("claude-code", status, { layer, ...(reason && { reason }) });

describe("the summary", () => {
  test.each<[string, CellResult[], string[]]>([
    ["every test passed", [at("L1", "passed"), at("L1", "passed")], [" Layers   L1 lint  ✓ 2/2 passed"]],
    [
      "a failure and a skip",
      [at("L4", "passed"), at("L4", "failed"), at("L4", "skipped", "unsupported")],
      [" Layers   L4 assemble  ✗ 1/3 passed · 1 failed · 1 skipped"],
    ],
    ["none ran", [at("L6", "skipped", "backend")], [" Layers   L6 activate  ○ 0/1 passed · 1 skipped"]],
    [
      "statistics that can't tell yet",
      [at("L7", "passed"), at("L7", "inconclusive")],
      [" Layers   L7 scenario  ~ 1/2 passed · 1 inconclusive"],
    ],
    [
      "the layers in one column",
      [at("L1", "passed"), at("L5", "passed"), at("L5", "skipped", "unsupported")],
      [" Layers   L1 lint  ✓ 1/1 passed", "          L5 wire  ✓ 1/2 passed · 1 skipped"],
    ],
    [
      "a filtered test counts nowhere",
      [at("L3", "passed"), at("L4", "skipped", "filtered")],
      [" Layers   L3 resolve  ✓ 1/1 passed"],
    ],
  ])("%s", (_, results, expected) => {
    const shown = summary(run(results));
    for (const line of expected) expect(shown).toContain(line);
  });

  test("the layers add up to the total", () => {
    const shown = summary(run([at("L4", "passed"), at("L4", "failed"), at("L5", "skipped", "unsupported")]));
    expect(shown.join("\n")).toContain(" Total    1 passed · 1 failed · 1 skipped");
  });

  test("a file that didn't load counts apart from the tests", () => {
    expect(summary(run([at("L3", "passed")], 2)).join("\n")).toContain("1 passed · 2 files didn't load");
    expect(summary(run([at("L3", "passed")], 1), "ru").join("\n")).toContain("не загрузился 1 файл");
  });

  test("Russian layers", () => {
    expect(summary(run([at("L5", "passed"), at("L5", "skipped", "unsupported")]), "ru")).toContain(
      " Слои    L5 wire  ✓ пройдено: 1/2 · пропущено: 1",
    );
  });
});
