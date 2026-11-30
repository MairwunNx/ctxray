import { expect, rule, skill, suite, test } from "@mairwunnx/ctxray";

// The examples of the test DSL, adapted to the payments fixture.
suite("payments", { fixture: "../payments" }, () => {
  // L3 needs no prompt: path rules depend only on the files the agent works with.
  test.resolve("payments rules attach to payment sources", { requires: ["pathRules"] }, async ({ resolve }) => {
    const loadout = await resolve({ cwd: "app", files: ["app/src/main/kotlin/payments/Charge.kt"] });
    expect(loadout).loads([".claude/rules/kotlin.md", rule(".claude/rules/payments.md")]);
    expect(loadout).not.loads(".claude/rules/web.md");
    expect(loadout.rules.get(".claude/rules/payments.md").reason).toBe("glob:**/payments/**/*.kt");
  });

  test.resolve("instructions of the app load in app", async ({ resolve }) => {
    const loadout = await resolve({ cwd: "app" });
    expect(loadout).loads("app/AGENTS.md");
    expect.on("codex", () => expect(loadout).loads("AGENTS.md"));
    // Claude Code takes the root CLAUDE.md here, but not what it imports: only the cwd's own imports expand.
    expect.on("claude-code", () => expect(loadout).loads(["CLAUDE.md", "app/CLAUDE.md"]));
    expect.on("claude-code", () => expect(loadout).not.loads("AGENTS.md"));
    expect(loadout).toMatchLoadoutSnapshot();
  });

  // L4 and L5 launch harnesses: fixtures/capture holds those examples.
  test.activate(
    "refund prompt → refunds skill",
    { prompt: "Make a partial refund for order 123", samples: 20, requires: ["skills"] },
    ({ runs }) => {
      expect(runs).loads(skill("refunds"), { min: 0.8 });
    },
  );
});
