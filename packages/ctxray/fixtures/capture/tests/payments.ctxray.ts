import { expect, mcp, only, skill, suite, test } from "@mairwunnx/ctxray";

// The L4 and L5 examples of the test DSL, adapted to the payments fixture.
suite("payments", { fixture: "../payments" }, () => {
  // L4: the real harness, the mock model, the first request.
  test.assemble("context budget", async ({ assemble }) => {
    const loadout = await assemble({ cwd: "app" });
    expect(loadout.tokens()).toBeLessThan(25_000);
    expect(loadout.tokens(mcp("jira"))).toBeLessThan(3_000);
    expect(loadout).loads([mcp("github"), mcp("jira")]);
    expect(loadout).toMatchLoadoutSnapshot();
  });

  // L5: the mock model reads a file. The nested AGENTS.md loads, through CLAUDE.md's import in Claude Code.
  // Codex has no path rules.
  test.wire("nested instructions load on read", { requires: ["pathRules"] }, async ({ session }) => {
    await session.model.read("app/src/main/kotlin/payments/Charge.kt");
    const next = await session.next();
    expect(next.added).loads("app/src/main/kotlin/payments/AGENTS.md");
    expect(next).toAgreeWithResolver();
    // The harness's own stream: Claude Code's init event names the MCP servers it connected.
    await expect.on(["claude-code"], async () => {
      const init = (await session.events()).find((event) => (event as { subtype?: string }).subtype === "init");
      expect((init as { mcp_servers?: unknown[] } | undefined)?.mcp_servers).toHaveLength(2);
    });
  });

  // L5: the test loads a skill and calls an MCP tool the way each harness does it: Codex and Cursor CLI read the
  // skill's SKILL.md, Cursor CLI reaches MCP tools through CallMcpTool.
  test.wire("a skill loads alone, an MCP tool answers", { requires: ["skills"] }, async ({ session }) => {
    await session.model.loadSkill(skill("refunds"));
    expect((await session.next()).added).loads(only(skill("refunds")));
    await session.model.callTool(mcp("jira").tool("search_issues"), { jql: "project = PAY" });
    expect(JSON.stringify((await session.next()).raw)).toMatch("search_issues done");
  });
});
