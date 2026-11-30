import { expect as bunExpect, describe, test } from "bun:test";
import { samplePlan, settle } from "./evals.ts";
import { CheckFailure, Inconclusive } from "./failure.ts";
import type { TestDefinition, TestOptions } from "./model.ts";
import { checkRoutes } from "./routes.ts";
import { type Run, runsOf } from "./runs.ts";
import { scopeIn } from "./scope.fixture.ts";
import { inCell } from "./scope.ts";

const run = (prompt: string, skills: string[]): Run => ({
  kind: "run",
  prompt,
  sample: 1,
  skills: skills.map((name) => ({ name, path: `.claude/skills/${name}/SKILL.md`, tokens: 10 })),
  rules: [],
  tools: [],
  changed: [],
  added: [],
  turns: 2,
  cut: true,
  loadout: undefined,
  snapshot: undefined,
});
const times = (count: number, make: () => Run) => Array.from({ length: count }, make);

const ROUTES = { "Refund order 123": "refunds", "Give the money back": "refunds", "Rename the flavour": null };

const verdict = async (runs: Run[], routes: NonNullable<TestOptions["routes"]> = ROUTES) => {
  const scope = await scopeIn("claude-code");
  try {
    inCell(scope, () => checkRoutes(runsOf(runs, [], []), routes));
    settle(scope);
    return ["passed", ...scope.stats.map((stat) => stat.subject)];
  } catch (error) {
    if (error instanceof Inconclusive) return ["inconclusive"];
    if (error instanceof CheckFailure) return ["failed", String(error.params["subject"])];
    throw error;
  }
};

describe("routes", () => {
  test.each<[string, Run[], string[]]>([
    [
      "each prompt loads its skill alone, the null one nothing",
      [
        ...times(8, () => run("Refund order 123", ["refunds"])),
        ...times(8, () => run("Give the money back", ["refunds"])),
        ...times(16, () => run("Rename the flavour", [])),
      ],
      ["passed", 'loads(only("refunds"))', "loads(nothing())"],
    ],
    [
      "a prompt that took payouts along fails its target",
      [
        ...times(8, () => run("Refund order 123", ["refunds", "payouts"])),
        ...times(8, () => run("Give the money back", ["refunds"])),
        ...times(16, () => run("Rename the flavour", [])),
      ],
      ["failed", 'loads(only("refunds"))'],
    ],
    [
      "a skill on the null prompt fails it",
      [
        ...times(16, () => run("Refund order 123", ["refunds"])),
        ...times(16, () => run("Rename the flavour", ["refunds"])),
      ],
      ["failed", "loads(nothing())"],
    ],
    ["too few runs to tell", [run("Refund order 123", ["refunds"]), run("Rename the flavour", [])], ["inconclusive"]],
  ])("%s", async (_, runs, expected) => {
    bunExpect(await verdict(runs)).toEqual(expected);
  });

  // Prompts that share a target share its runs: 16 for the defaults, split between them.
  test("each target gets the config's runs, split between its prompts", () => {
    const definition = { kind: "activate", options: { routes: ROUTES } } as unknown as TestDefinition;
    bunExpect(samplePlan(definition, 16).map(({ prompt, samples }) => [prompt.text, samples])).toEqual([
      ["Refund order 123", 8],
      ["Give the money back", 8],
      ["Rename the flavour", 16],
    ]);
  });
});
