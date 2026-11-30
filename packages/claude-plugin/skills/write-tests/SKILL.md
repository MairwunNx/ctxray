---
name: write-tests
description: Write or fix ctxray tests (*.ctxray.ts) that check what an agent harness loads – rules on read, context budgets, skills a prompt picks. Use when the user asks to test their CLAUDE.md, rules, skills, or MCP setup with ctxray.
---

# Writing ctxray tests

ctxray tests check what Claude Code, Codex, Cursor, Gemini CLI, or OpenCode load into a model's context. A test file is `<name>.ctxray.ts` anywhere in the project and reads like a Bun or Vitest test. Run them with `ctxray test`.

```ts
import { anyOf, corpus, expect, mcp, nothing, only, rule, rules, skill, skills, suite, test } from "@mairwunnx/ctxray";
```

## Pick the layer

L1 (lint) and L2 (policies in `ctxray.config.ts`) run without tests. The method of `test` picks the layer:

| Method | Layer | What the test gets | Cost |
| --- | --- | --- | --- |
| `test.resolve` | L3 | `resolve({ cwd?, files? })`: the loadout the harness would build, predicted from files | instant, no harness |
| `test.assemble` | L4 | `assemble({ cwd?, prompt? })`: the loadout of the first request the real harness sends to a mock model | launches the harness |
| `test.wire` | L5 | `session`: drive the mock model turn by turn, `await session.next()` is a loadout too | launches the harness |
| `test.activate` | L6 | `runs`: which skills and rules a real model picked for prompts | needs `--backend real` or `replay` |
| `test.scenario` | L7 | `run`: one whole agent run against a real model | needs `--backend real` or `replay` |

Prefer the lowest layer that proves the point. Most rule tests are L3. Use L4 for budgets of the real request, because the system prompt and tool schemas only exist there.

## One question on every layer: loads, lists, tokens

```ts
suite("payments", { fixture: "../payments" }, () => {   // fixture: the project folder, relative to this file
  test.resolve("payment rules load for payment code", async ({ resolve }) => {
    const loadout = await resolve({ cwd: "app", files: ["app/src/main/kotlin/payments/Charge.kt"] });
    expect(loadout).loads(rule(".claude/rules/payments.md"));
    expect(loadout).not.loads(".claude/rules/web.md");
    expect(loadout).lists(skill("refunds"));             // the model sees its description
    expect(loadout.tokens("rules")).toBeLessThan(4_000);
  });
});
```

- `expect(x).loads(target)` works on an L3 or L4 loadout, an L5 step (`await session.next()`) or what it added (`step.added`), an L7 `run`, and L6 `runs` (then a threshold goes second: `loads(skill("refunds"), { min: 0.9 })`, `.not.loads(x, { max: 0.1 })`).
- `expect(x).lists(skill)`: the skill is in the listing the model picks from. Its body loads only when picked.
- `resolve("app/**/payments/**")` or `resolve({ files: "app/**", except: "app/**/payments/**" })`: a glob checks every matching file on its own (1000 at most, spread evenly, unless `sample` says otherwise), and a failure names the files where the check broke. `toInclude("**/*.kt")` matches entries by glob.
- `loadout.tokens()` is the whole context, `tokens("system" | "rules" | "skills" | "mcp" | "commands" | "tools")` one component, `tokens(rule(…) | skill(…) | mcp("jira"))` one entry, a list their sum. L3 knows no MCP schemas.
- If the project has `ctxray-env.d.ts`, `rule()`, `skill()`, and `mcp()` accept only the names in it: run `ctxray types` after adding a rule or a skill.
- Targets: `rule(path)`, `skill(name)`, `mcp(server)` and `mcp(server).tool(name)`, a plain string (a path, a skill or MCP server name, a project file, or a glob; a name two kinds share fails and asks for a selector), a set from `rules({…})` or `skills({…})`, or a list, every one of which must load. `.not` means none of them.
- `only(x)`: x loads and nothing else that loads on demand (rules by path or intent, skill bodies). `nothing()`: nothing on demand. `anyOf(x)`: at least one.
- `test.<kind>(name, body)` or `test.<kind>(name, options, body)`. Every test runs once per configured harness and gets `harness` in its context.
- Options: `requires` (capabilities: `skills`, `pathRules`, `intentRules`, `mcp`, `hooks`, `headless`, `proxyable`; a harness without one skips the test), `retries`, `timeout` (ms), `cwd` (L4–L7), and for L6/L7 `prompt`, `positive`, `negative`, `samples`, `turns`, and `min` (L7 pass share).
- `expect.on("codex", () => …)` or `expect.on(["claude-code"], …)` scopes checks to some harnesses.
- Entry lists (`loadout.rules`, `loadout.skills.listed`, `loadout.mcp.servers`, …) are arrays with `.get(pathOrName)`, for fields like `reason`.

## Other matchers

- General: `toBe`, `toEqual` (an entry list against string ids compares ids in order), `toBeDefined`, `toBeUndefined`, `toHaveLength`, `toMatch`, `toInclude(idOrIds)`, and `.not` before any of them.
- Numbers: `toBeLessThan`, `toBeLessThanOrEqual`, `toBeGreaterThan`, `toBeGreaterThanOrEqual`.
- Snapshot: `expect(loadout).toMatchLoadoutSnapshot()` on an L3, L4, or L5 loadout. Stored next to the test in `__snapshots__/`; `ctxray test -u` updates it.
- L5: `expect(step).toAgreeWithResolver()` fails when the harness loaded something L3 didn't predict, or the other way round.

## L4 and L5

```ts
test.assemble("context budget", async ({ assemble }) => {
  const loadout = await assemble({ cwd: "app" });
  expect(loadout.tokens()).toBeLessThan(25_000);
  expect(loadout.tokens(mcp("jira"))).toBeLessThan(3_000);
  expect(loadout).loads(nothing());                    // no skill body or path rule at the start
});

test.wire("nested instructions load on read", { requires: ["pathRules"] }, async ({ session }) => {
  await session.model.read("app/src/main/kotlin/payments/Charge.kt");
  const step = await session.next();
  expect(step.added).loads("app/src/main/kotlin/payments/AGENTS.md");
  expect(step).toAgreeWithResolver();
});
```

The test plays the model with `session.model`: `read(path)`, `loadSkill(skill("refunds"))`, `callTool(mcp("jira").tool("search_issues"), input)`, `runCommand("ls")`, `write(path, content)`, and `say(text)`. ctxray turns each into the harness's own tool: Codex and Cursor CLI load a skill by reading its SKILL.md, Cursor CLI calls MCP tools through `CallMcpTool`. `calls(tool, input)` sends any tool by the harness's own name.

## Many rules at once: sets and corpus

```ts
const payments = rules({ owner: "@acme/payments" });   // or { under: "payments/" }, { activation: "path" }, { except: "…" }
const prompts = corpus("./prompts/payments.ts");        // { positive: [...], negative: [...] }

test.resolve.each(payments.where({ activation: "path" }))(
  "{rule.path} attaches to matching files",
  { requires: ["pathRules"] },
  async ({ rule, resolve }) => {
    for (const file of rule.matchingFiles({ sample: 3 })) expect(await resolve({ files: [file] })).loads(rule.path);
    const other = rule.nonMatchingFile();
    if (other) expect(await resolve({ files: [other] })).not.loads(rule.path);
  },
);

test.activate("payments prompts pick the refunds skill alone", { positive: prompts.positive, negative: prompts.negative }, ({ runs }) => {
  expect(runs.positive).loads(only(skill("refunds")), { min: 0.9 });
  expect(runs.negative).loads(nothing());
  expect(runs).not.loads(skills({ except: "refunds" }));
});
```

A routing table needs no body: `test.activate("payments routing", { routes: { "Refund order 123": "refunds", "Rename the build flavour": null } })` checks that each prompt loads its skill alone and the `null` ones nothing. `runs.of(prompt)` gives the runs of one prompt.

`owner` reads CODEOWNERS. Activation is `always`, `path` (instructions with globs), `intent` (skills the model picks), or `manual`. `ctxray gen-prompts --from-descriptions --out <file>` writes a corpus from the skills' descriptions.

## Running

- `ctxray test` runs everything. `--layer L1-L3` for a quick check, `--filter <text>` by name, `--harness claude-code,codex`.
- L6 and L7 need a real model: `ctxray test --backend real --record --budget 3` asks it once and keeps the answers, then `--backend replay` replays them for free in CI. Ask the user before running a real backend, because it costs money.
- A failed `toMatchLoadoutSnapshot` after an intended change: rerun with `-u` and show the user the diff.

## Habits

- One behaviour per test, named the way a person would say it: “payment rules load for payment code”.
- Check by path or name, never by token counts that move with every edit, except in explicit budgets.
- Add `requires` when a harness lacks the mechanism (Codex has no path rules), instead of `expect.on` branches.
- Before writing tests, run `ctxray inspect` (or the `inspect` tool of ctxray's MCP server) to see what the project loads now.
