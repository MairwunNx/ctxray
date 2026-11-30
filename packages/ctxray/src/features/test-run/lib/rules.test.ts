import { describe, expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import type { CheckFailure } from "./failure.ts";
import { type ItemSelector, type ItemSet, rules, selectSet, skills } from "./rules.ts";
import { scopeIn } from "./scope.fixture.ts";
import { inCell } from "./scope.ts";

const paths = async (harness: HarnessId, set: ItemSet) =>
  selectSet(await scopeIn(harness), set).map((item) => item.path);

describe("rules() and skills() on the payments fixture", () => {
  test.each<[string, HarnessId, ItemSet, string[]]>([
    [
      "rules by owner",
      "claude-code",
      rules({ owner: "@ACME/payments" }),
      ["app/src/main/kotlin/payments/AGENTS.md", "app/src/main/kotlin/payments/CLAUDE.md", ".claude/rules/payments.md"],
    ],
    ["skills by owner", "claude-code", skills({ owner: "@acme/payments" }), [".claude/skills/refunds/SKILL.md"]],
    [
      "owner and activation",
      "claude-code",
      rules({ owner: "@acme/payments" }).where({ activation: "path" }),
      [".claude/rules/payments.md"],
    ],
    [
      "skills except one by name",
      "claude-code",
      skills({ except: "refunds" }),
      [
        ".claude/skills/payouts/SKILL.md",
        ".claude/skills/release/SKILL.md",
        "app/.claude/skills/android-build/SKILL.md",
      ],
    ],
    [
      "except a list and a glob",
      "claude-code",
      skills({ except: ["refunds", "app/**"] }),
      [".claude/skills/payouts/SKILL.md", ".claude/skills/release/SKILL.md"],
    ],
    [
      "rules except a path",
      "codex",
      rules({ under: "app", except: "app/AGENTS.md" }),
      ["app/src/main/kotlin/payments/AGENTS.md"],
    ],
    [
      "under a folder",
      "codex",
      rules({ under: "./app/" }),
      ["app/AGENTS.md", "app/src/main/kotlin/payments/AGENTS.md"],
    ],
    ["under a glob", "codex", rules({ under: "**/payments/*.md" }), ["app/src/main/kotlin/payments/AGENTS.md"]],
  ])("%s for %s", async (_, harness, set, expected) => {
    expect(await paths(harness, set)).toEqual(expected);
  });

  test.each<[string, ItemSelector, MessageKey]>([
    ["an empty selection fails", { owner: "@nobody" }, "select.empty"],
    ["a typo in a folder fails", { under: "ap" }, "select.empty"],
    ["excluding everything fails", { except: "**" }, "select.empty"],
  ])("%s", async (_, selector, key) => {
    const error = await paths("codex", rules(selector)).catch((caught: CheckFailure) => caught);
    expect((error as CheckFailure).key).toBe(key);
  });

  test("an owner without CODEOWNERS fails", async () => {
    const scope = await scopeIn("codex");
    const bare = { ...scope, workspace: { ...scope.workspace, codeowners: undefined } };
    expect(() => selectSet(bare, rules({ owner: "@acme/payments" }))).toThrow("needs a CODEOWNERS file");
  });
});

describe("a set inside a test", () => {
  test.each<[ItemSelector, string]>([
    [{ under: "app/src/**" }, "app/src"],
    [{ owner: "@acme/payments", activation: "always" }, "app/src/main/kotlin/payments"],
    [{ owner: "@acme/payments" }, ""],
  ])("%p lives in %p", async (selector, root) => {
    expect(inCell(await scopeIn("claude-code"), () => rules(selector).root)).toBe(root);
  });

  test("outside a test it can't know the harness", () => {
    expect(() => rules().root).toThrow("only inside a running test");
  });

  test("a rule knows the files that load it", async () => {
    const [rule] = selectSet(await scopeIn("claude-code"), rules({ under: ".claude/rules/kotlin.md" }));
    expect(rule?.matchingFiles()).toEqual([
      "app/src/main/kotlin/payments/Charge.kt",
      "app/src/main/kotlin/web/Page.kt",
    ]);
    expect(rule?.matchingFiles({ sample: 1 })).toEqual(["app/src/main/kotlin/payments/Charge.kt"]);
    expect(rule?.nonMatchingFile()).toBe(".agents/skills/payouts/SKILL.md");
  });
});
