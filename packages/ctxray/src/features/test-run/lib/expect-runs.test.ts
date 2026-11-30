import { expect as bunExpect, describe, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import type { Threshold } from "#shared/stats/index.ts";
import { contentsOfRun } from "./contents-run.ts";
import { checkBroken, judgeScenario, settle } from "./evals.ts";
import { expect } from "./expect.ts";
import { CheckFailure, Inconclusive } from "./failure.ts";
import { skills } from "./rules.ts";
import { type Run, runsOf } from "./runs.ts";
import { scopeIn } from "./scope.fixture.ts";
import { inCell } from "./scope.ts";
import { anyOf, mcp, nothing, only, skill } from "./selectors.ts";

const run = (skills: string[], rules: string[] = [], error?: Run["error"], tools: Run["tools"] = []): Run => ({
  kind: "run",
  prompt: "Refund order 123",
  sample: 1,
  skills: skills.map((name) => ({ name, path: `.claude/skills/${name}/SKILL.md`, tokens: 10 })),
  rules,
  tools,
  changed: [],
  added: [],
  turns: 2,
  cut: true,
  loadout: undefined,
  snapshot: undefined,
  error,
});

const times = (count: number, make: () => Run) => Array.from({ length: count }, make);
const BROKEN = { kind: "error" as const, message: "crashed", where: undefined };

const outcome = async (check: () => void, activate?: { min: number; max: number }) => {
  const scope = { ...(await scopeIn("claude-code")), ...(activate && { activate }) };
  try {
    inCell(scope, check);
    settle(scope);
    return ["passed", scope.stats.map((stat) => stat.subject)];
  } catch (error) {
    if (error instanceof Inconclusive) return ["inconclusive", error.key];
    if (error instanceof CheckFailure) return ["failed", error.key];
    throw error;
  }
};

describe("loads() over runs", () => {
  test.each<[string, Run[], (runs: readonly Run[]) => void, (string | string[])[]]>([
    [
      "19 of 20 clear min 0.75",
      [...times(19, () => run(["refunds"])), run([])],
      (runs) => expect(runs).loads(skill("refunds"), { min: 0.75 }),
      ["passed", ["loads(skill(refunds))"]],
    ],
    [
      "14 of 20 miss min 0.9",
      [...times(14, () => run(["refunds"])), ...times(6, () => run([]))],
      (runs) => expect(runs).loads("refunds", { min: 0.9 }),
      ["failed", "activate.failed"],
    ],
    [
      "10 of 10 can't settle the default min 0.8 yet",
      times(10, () => run(["refunds"])),
      (runs) => expect(runs).loads(skill("refunds")),
      ["inconclusive", "activate.inconclusive"],
    ],
    [
      "a skill that never loads stays under max",
      times(80, () => run(["refunds"])),
      (runs) => expect(runs).not.loads(skill("payouts"), { max: 0.05 } as Threshold),
      ["passed", ["not loads(skill(payouts))"]],
    ],
    [
      "anyOf counts a rule or a skill",
      times(40, () => run([], [".claude/rules/payments.md"])),
      (runs) => expect(runs).loads(anyOf([".claude/rules/payments.md", "payouts"]), { min: 0.9 }),
      ["passed", ['loads(anyOf([".claude/rules/payments.md", "payouts"]))']],
    ],
    [
      "only: refunds alone, every run",
      times(40, () => run(["refunds"])),
      (runs) => expect(runs).loads(only(skill("refunds")), { min: 0.9 }),
      ["passed", ["loads(only(skill(refunds)))"]],
    ],
    [
      "only: a run that took payouts too counts against it",
      [...times(20, () => run(["refunds"])), ...times(20, () => run(["refunds", "payouts"]))],
      (runs) => expect(runs).loads(only(skill("refunds")), { min: 0.9 }),
      ["failed", "activate.failed"],
    ],
    [
      "nothing: no skill and no rule on demand",
      times(40, () => run([])),
      (runs) => expect(runs).loads(nothing(), { min: 0.9 }),
      ["passed", ["loads(nothing())"]],
    ],
    [
      "nothing except refunds, through a set",
      [...times(39, () => run(["refunds"])), run([])],
      (runs) => expect(runs).not.loads(skills({ except: "refunds" }), { max: 0.1 }),
      ["passed", ['not loads(skills({"except":"refunds"}))']],
    ],
    [
      ".not counts a run that loaded any one of a list",
      times(40, () => run(["payouts"])),
      (runs) => expect(runs).not.loads(["refunds", "payouts"]),
      ["failed", "activate.failed"],
    ],
    [
      "an MCP server the agent called",
      times(40, () => run([], [], undefined, [{ name: "mcp__jira__create_issue", input: {} }])),
      (runs) => expect(runs).loads(mcp("jira"), { min: 0.9 }),
      ["passed", ["loads(mcp(jira))"]],
    ],
    [
      "broken runs count for nothing",
      [...times(40, () => run(["refunds"])), ...times(5, () => run([], [], BROKEN))],
      (runs) => expect(runs).loads(skill("refunds"), { min: 0.9 }),
      ["passed", ["loads(skill(refunds))"]],
    ],
    [
      "a failure wins over an earlier inconclusive check",
      times(10, () => run(["refunds"])),
      (runs) => {
        expect(runs).loads(skill("refunds"));
        expect(runs).not.loads(skill("refunds"));
      },
      ["failed", "activate.failed"],
    ],
  ])("%s", async (_, runs, check, expected) => {
    bunExpect(await outcome(() => check(runsOf(runs, [], [])))).toEqual(expected);
  });

  test.each<[HarnessId, string]>([
    ["claude-code", "mcp__jira__create_issue"],
    ["codex", "mcp__jira__create_issue"],
    ["gemini-cli", "mcp_jira_create_issue"],
    ["cursor-cli", "mcp_jira_create_issue"],
    ["opencode", "jira_create_issue"],
  ])("%s: a call to %s counts for mcp(jira) and its tool", async (harness, name) => {
    const scope = await scopeIn(harness);
    const withJira = {
      ...scope,
      inventory: { ...scope.inventory, mcp: [{ name: "jira", path: ".mcp.json", enabled: true }] },
    };
    const called = run([], [], undefined, [{ name, input: {} }]);
    const contents = contentsOfRun(called, withJira);
    bunExpect([contents.servers, contents.tools]).toEqual([["jira"], ["jira/create_issue"]]);
    bunExpect(contentsOfRun(run([], [], undefined, [{ name: "Read", input: {} }]), withJira).servers).toEqual([]);
  });

  // 16 runs prove the default 0.8, as many as an L6 test makes by default. The config's thresholds win.
  test.each<[string, { min: number; max: number } | undefined, string]>([
    ["the defaults", undefined, "passed"],
    ["the config's min 0.9", { min: 0.9, max: 0.1 }, "inconclusive"],
  ])("16 of 16 with %s", async (_, activate, verdict) => {
    const runs = runsOf(
      times(16, () => run(["refunds"])),
      [],
      [],
    );
    const [result] = await outcome(() => expect(runs).loads(skill("refunds")), activate);
    bunExpect(result).toBe(verdict);
  });

  test("every run broken fails with the first one's failure", () => {
    bunExpect(() => checkBroken([run([], [], BROKEN)])).toThrow("failed");
  });
});

describe("judgeScenario", () => {
  const passes = async (run: Run) => {
    if (run.skills.length === 0) throw new CheckFailure("expect.failed", { call: "expect(run)" });
  };

  test.each<[string, Run[], number | undefined, string]>([
    ["every run passes", times(3, () => run(["refunds"])), undefined, "passed"],
    ["one run fails without min", [run(["refunds"]), run([])], undefined, "failed"],
    ["a share of runs clears min", [...times(40, () => run(["refunds"])), run([])], 0.8, "passed"],
    ["too few runs to tell", [...times(4, () => run(["refunds"])), run([])], 0.6, "inconclusive"],
    ["a broken run fails", [run(["refunds"], [], BROKEN)], undefined, "failed"],
  ])("%s", async (_, runs, min, expected) => {
    const scope = await scopeIn("claude-code");
    try {
      await judgeScenario(runs, scope, min, passes);
      settle(scope);
      bunExpect("passed").toBe(expected);
    } catch (error) {
      bunExpect(error instanceof Inconclusive ? "inconclusive" : "failed").toBe(expected);
    }
  });
});
