import { expect as bunExpect, describe, test } from "bun:test";
import { expect } from "./expect.ts";
import { CheckFailure } from "./failure.ts";
import { resolveIn } from "./loadout.ts";
import { rules, skills } from "./rules.ts";
import { scopeIn } from "./scope.fixture.ts";
import { type CellScope, inCell } from "./scope.ts";
import { anyOf, mcp, nothing, only, rule, skill, type Target } from "./selectors.ts";

// loads(), lists(), and tokens() on an L3 loadout of the payments fixture.
describe("loads, lists, and tokens", () => {
  const within = async (harness: "claude-code" | "codex", body: (scope: CellScope) => Promise<unknown> | unknown) => {
    const scope = await scopeIn(harness);
    return inCell(scope, () => body(scope));
  };

  const CHARGE = "app/src/main/kotlin/payments/Charge.kt";
  const failure = (check: () => void) => {
    try {
      check();
      return "passed";
    } catch (error) {
      if (!(error instanceof CheckFailure)) throw error;
      return error.key === "expect.failed" ? String(error.params["call"]) : error.key;
    }
  };

  // What loads for Charge.kt on Claude Code, through every form a target takes.
  test.each<[string, (l: Awaited<ReturnType<ReturnType<typeof resolveIn>>>) => void, string]>([
    ["a rule by path", (l) => expect(l).loads(rule(".claude/rules/payments.md")), "passed"],
    ["a rule as a string", (l) => expect(l).loads(".claude/rules/payments.md"), "passed"],
    ["a list: every one", (l) => expect(l).loads(["CLAUDE.md", ".claude/rules/kotlin.md"]), "passed"],
    [
      "a list with one missing",
      (l) => expect(l).loads(["CLAUDE.md", ".claude/rules/web.md"]),
      'expect(received).loads(["CLAUDE.md", ".claude/rules/web.md"])',
    ],
    [".not: none of them", (l) => expect(l).not.loads([".claude/rules/web.md", "docs/architecture.md"]), "passed"],
    [
      ".not fails on any one",
      (l) => expect(l).not.loads([".claude/rules/web.md", "CLAUDE.md"]),
      'expect(received).not.loads([".claude/rules/web.md", "CLAUDE.md"])',
    ],
    ["a set", (l) => expect(l).loads(rules({ owner: "@acme/payments", activation: "path" })), "passed"],
    ["a glob", (l) => expect(l).loads("**/payments/*.md"), "passed"],
    ["anyOf", (l) => expect(l).loads(anyOf([".claude/rules/web.md", ".claude/rules/kotlin.md"])), "passed"],
    ["an MCP server", (l) => expect(l).loads(mcp("jira")), "passed"],
    ["an MCP server by name", (l) => expect(l).loads("github"), "passed"],
    ["a skill is listed", (l) => expect(l).lists(skill("refunds")), "passed"],
    ["a skill by name is listed", (l) => expect(l).lists("refunds"), "passed"],
    ["but its body doesn't load", (l) => expect(l).not.loads(skill("refunds")), "passed"],
    ["lists() takes skills only", (l) => expect(l).lists(rule("CLAUDE.md")), "select.listsSkills"],
    ["nothing(): path rules loaded", (l) => expect(l).loads(nothing()), "expect(received).loads(nothing())"],
    [
      "only(): the path rules, nothing else on demand",
      (l) =>
        expect(l).loads(
          only([
            "app/CLAUDE.md",
            "app/AGENTS.md",
            "**/payments/*.md",
            ".claude/rules/kotlin.md",
            ".claude/rules/payments.md",
          ]),
        ),
      "passed",
    ],
    [
      "only(): a part of them",
      (l) => expect(l).loads(only(rules({ activation: "path", under: ".claude/rules" }))),
      'expect(received).loads(only(rules({"activation":"path","under":".claude/rules"})))',
    ],
    ["a name nobody has", (l) => expect(l).loads("refund"), "select.unknown"],
    ["a glob nothing matches", (l) => expect(l).loads("**/nowhere/*.md"), "select.noMatch"],
    ["a project file no harness loads", (l) => expect(l).not.loads("docs/architecture.md"), "passed"],
    ["only() inside a list", (l) => expect(l).loads([only("CLAUDE.md")] as Target), "select.nested"],
    ["a threshold off the runs", (l) => expect(l).loads("CLAUDE.md", { min: 0.5 }), "expect.thresholdRuns"],
    ["something that isn't a loadout", () => expect({}).loads("CLAUDE.md"), "expect.notLoadout"],
  ])("%s", async (_, check, expected) => {
    await within("claude-code", async (scope) => {
      const loadout = await resolveIn(scope)({ files: [CHARGE] });
      bunExpect(failure(() => check(loadout))).toBe(expected);
    });
  });

  test.each<["claude-code" | "codex", string]>([
    ["claude-code", "CLAUDE.md"],
    ["codex", "AGENTS.md"],
  ])("a name two kinds share needs a selector on %s", async (harness, root) => {
    await within(harness, async (scope) => {
      const loadout = await resolveIn(scope)();
      bunExpect(failure(() => expect(loadout).loads(root))).toBe("passed");
      const ambiguous = {
        ...scope,
        inventory: { ...scope.inventory, mcp: [{ name: root, path: ".mcp.json", enabled: true }] },
      };
      bunExpect(inCell(ambiguous, () => failure(() => expect(loadout).loads(root)))).toBe("select.ambiguous");
    });
  });

  test("tokens() counts the whole, a component, an entry, and a set", async () => {
    await within("claude-code", async (scope) => {
      const l = await resolveIn(scope)({ files: [CHARGE] });
      const payments = l.tokens(rule(".claude/rules/payments.md"));
      bunExpect(payments).toBe(l.rules.get(".claude/rules/payments.md").tokens);
      bunExpect(l.tokens("rules")).toBe(l.rules.reduce((sum, one) => sum + one.tokens, 0));
      bunExpect(l.tokens()).toBeGreaterThanOrEqual(l.tokens("rules") + l.tokens("skills"));
      bunExpect(l.tokens([".claude/rules/payments.md", ".claude/rules/kotlin.md"])).toBeGreaterThan(payments);
      bunExpect(l.tokens(skill("refunds"))).toBeGreaterThan(0);
      bunExpect(failure(() => l.tokens(mcp("jira")))).toBe("tokens.noMcpSchemas");
      bunExpect(failure(() => l.tokens(rule(".claude/rules/web.md")))).toBe("expect.noEntry");
      bunExpect(l.tokens.exact).toBe(false);
    });
  });

  test("skills() selects skills, rules() rules", async () => {
    await within("claude-code", async (scope) => {
      const loadout = await resolveIn(scope)({ files: [CHARGE] });
      bunExpect(failure(() => expect(loadout).lists(skills({ activation: "intent", except: "android-build" })))).toBe(
        "passed",
      );
      bunExpect(
        failure(() =>
          expect(loadout).loads(rules({ under: ".claude/rules", except: "**/web.md" }).where({ activation: "path" })),
        ),
      ).toBe("passed");
    });
  });
});
