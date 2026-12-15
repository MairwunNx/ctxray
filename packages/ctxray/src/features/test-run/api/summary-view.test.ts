import { expect, test } from "bun:test";
import type { HarnessId, LoadoutSnapshot } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import { toPlain } from "#shared/render/index.ts";
import type { CellResult } from "../lib/run.ts";
import type { TestRunResult } from "../test-run.action.ts";
import { summaryView } from "./summary-view.ts";

const lost = (harness: HarnessId) =>
  ({
    file: "/repo/tests/a.ctxray.ts",
    name: "starting context",
    check: "context",
    layer: "L4",
    harness,
    status: "passed",
    sessions: [
      {
        start: {
          mcp: {
            tools: [
              { server: "my docs", name: "find", shadowedBy: { server: "my_docs", tool: "find" }, tokens: 0 },
              { server: "my_docs", name: "find", tokens: 10 },
            ],
          },
        } as unknown as LoadoutSnapshot,
      },
    ],
  }) as unknown as CellResult;

// The starting context of every harness names the MCP tools the model never gets, in the console too.
test.each([
  ["en", "claude-code: my docs/find never reaches the model: it gets my_docs/find under that name"],
  ["ru", "opencode: my docs/find не дойдёт до модели: под этим именем она получит my_docs/find"],
])("the summary in %s names a lost MCP tool", (lang, line) => {
  const harness = line.split(":")[0] as HarnessId;
  const result = {
    files: [],
    broken: [],
    results: [lost(harness)],
    snapshots: { written: 0, updated: 0 },
    cassettes: 0,
    unrecorded: 0,
    unchecked: 0,
    duration: 1,
  } as unknown as TestRunResult;
  const words = { t: createTranslator(lang), clean: (text: string) => text, cwd: "/repo" };
  expect(toPlain(summaryView(result, words, "0.1.0")).split("\n")).toContain(` ${line}`);
});
