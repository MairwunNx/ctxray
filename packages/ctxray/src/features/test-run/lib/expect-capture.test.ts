import { expect as bunExpect, describe, test } from "bun:test";
import { join } from "node:path";
import { buildLoadout, CAPTURE_ADAPTERS, copiesKeyOf, openProject, STATIC_ADAPTERS } from "#entities/harness/index.ts";
import type { Exchange } from "#shared/contract/index.ts";
import { type CapturedRequest, toCaptured, toStep } from "./captured.ts";
import { expect } from "./expect.ts";
import { skillDrift } from "./expect-capture.ts";
import { CheckFailure } from "./failure.ts";
import { scopeIn } from "./scope.fixture.ts";
import { inCell } from "./scope.ts";
import { nothing, only, rule, skill } from "./selectors.ts";

// Requests Claude Code 2.1.311 sent for the capture fixture, started in `app`, before and after it read Charge.kt.
const FIXTURES = join(import.meta.dir, "../../../../fixtures");
const project = await openProject(join(FIXTURES, "capture/payments"));
const inventory = await STATIC_ADAPTERS["claude-code"]?.discover(project);
const READ = "app/src/main/kotlin/payments/Charge.kt";

const requestOf = async (index: number, files: string[]): Promise<CapturedRequest> => {
  const raw = (await Bun.file(join(FIXTURES, `payloads/claude-code-${index}.json`)).json()) as Exchange;
  const resolve = STATIC_ADAPTERS["claude-code"]?.resolve;
  const segment = CAPTURE_ADAPTERS["claude-code"]?.segment;
  if (!inventory || !resolve || !segment) throw new Error("claude-code adapters");
  const predicted = resolve(inventory, { cwd: "app", files });
  const loadout = buildLoadout({
    harness: { name: "claude-code", version: "2.1.311", model: "claude-sonnet-5-5" },
    segments: segment(raw, "<work>"),
    inventory,
    predicted,
    servers: {},
    work: "<work>",
    first: index === 0,
  });
  const before = index === 0 ? [] : (await requestOf(index - 1, [])).rules.map((one) => one.path);
  const rules = loadout.rules.filter((one) => !before.includes(one.path));
  const added = { rules: rules.map((one) => one.path), skills: [] };
  return toStep(
    toCaptured(loadout),
    { kind: "request", index, added, predicted, raw, snapshot: loadout },
    { rules, skills: [] },
  );
};

const failureOf = (check: () => void) => {
  try {
    check();
    return undefined;
  } catch (error) {
    if (!(error instanceof CheckFailure)) throw error;
    return [error.key, ...error.lines.map((line) => `${line.label}: ${line.value}`)];
  }
};

// The capture fixture is the payments project: its inventory names what strings and selectors mean.
const inPayments = async <T>(check: () => T) => inCell(await scopeIn("claude-code"), check);

describe("loads() on a step and on what it added", () => {
  test.each<[string, (step: CapturedRequest) => void, string[] | undefined]>([
    ["a rule the read brought in", (step) => expect(step.added).loads(rule(".claude/rules/payments.md")), undefined],
    ["the step holds a rule from the start", (step) => expect(step).loads("CLAUDE.md"), undefined],
    [
      "a rule from the start isn't something the read added",
      (step) => expect(step.added).not.loads("CLAUDE.md"),
      undefined,
    ],
    [
      "a rule the read brought in, with .not",
      (step) => expect(step.added).not.loads(".claude/rules/kotlin.md"),
      ["expect.failed", "expect.unexpected: .claude/rules/kotlin.md", bunExpect.stringContaining("expect.received:")],
    ],
    [
      "a rule that never loaded",
      (step) => expect(step).loads(rule(".claude/rules/web.md")),
      ["expect.failed", "expect.missing: .claude/rules/web.md", bunExpect.stringContaining("expect.received:")],
    ],
    [
      "only() names what else the read added",
      (step) => expect(step.added).loads(only(".claude/rules/payments.md")),
      [
        "expect.failed",
        "expect.missing: —",
        bunExpect.stringContaining("expect.extra:"),
        bunExpect.stringContaining("expect.received:"),
      ],
    ],
    ["no skill body loaded", (step) => expect(step).not.loads(skill("refunds")), undefined],
    ["the read loaded path rules, so not nothing()", (step) => expect(step.added).not.loads(nothing()), undefined],
  ])("%s", async (_, check, expected) => {
    const step = await requestOf(1, [READ]);
    bunExpect(await inPayments(() => failureOf(() => check(step)))).toEqual(expected);
  });

  test("tokens() of the step: the whole, a component, an MCP server", async () => {
    const step = await requestOf(1, [READ]);
    await inPayments(() => {
      bunExpect(step.tokens()).toBe(step.snapshot.tokens.total);
      bunExpect(step.tokens("rules")).toBe(step.snapshot.tokens.byComponent.rules ?? 0);
      bunExpect(step.tokens(rule(".claude/rules/payments.md"))).toBeGreaterThan(0);
    });
  });
});

describe("toAgreeWithResolver", () => {
  test.each<[string, number, string[]]>([
    ["the start in `app`, imports of the root CLAUDE.md left out", 0, []],
    ["after the read of Charge.kt", 1, [READ]],
  ])("agrees on %s", async (_, index, files) => {
    const request = await requestOf(index, files);
    bunExpect(failureOf(() => expect(request).toAgreeWithResolver())).toBeUndefined();
  });

  test("names what only one side has", async () => {
    // The first request, held against a prediction for a file the harness hasn't read yet.
    const request = await requestOf(0, [READ]);
    bunExpect(failureOf(() => expect(request).toAgreeWithResolver())).toEqual([
      "drift.found",
      "drift.onlyResolver: app/src/main/kotlin/payments/CLAUDE.md, app/src/main/kotlin/payments/AGENTS.md, .claude/rules/kotlin.md, .claude/rules/payments.md",
    ]);
  });

  test("takes only requests", () => {
    bunExpect(failureOf(() => expect({}).toAgreeWithResolver())?.[0]).toBe("expect.notRequest");
  });
});

// L3 and the harness agree on skills only when each folder's skill shows as often on both sides.
test.each([
  ["the same skills", ["a x", "b x"], ["a x", "b x"], [], []],
  ["a skill listed twice", ["a x", "a x"], ["a x"], ["a (x)"], []],
  ["the copy of another folder", ["a y"], ["a x"], ["a (y)"], ["a (x)"]],
  ["a copy the harness drops", ["a x"], ["a x", "a y"], [], ["a (y)"]],
  ["one of them, the first", ["a x"], ["a x *", "a y *"], [], []],
  ["one of them, the second", ["a y"], ["a x *", "a y *"], [], []],
  ["one of them, none taken", ["a z"], ["a x *", "a y *"], ["a (z)"], ["a (x)", "a (y)"]],
  ["one of them, both taken", ["a x", "a y"], ["a x *", "a y *"], ["a (y)"], []],
])("skill drift by name: %s", (_, harness, resolver, onlyHarness, onlyResolver) => {
  const named = (spec: string) => {
    const [name = "", path, mark] = spec.split(" ");
    return { name, path, ...(mark && { oneOf: true }) };
  };
  bunExpect(skillDrift(harness.map(named), resolver.map(named), copiesKeyOf("opencode"))).toEqual({
    onlyHarness,
    onlyResolver,
  });
});

// Cursor CLI takes the copies of one folder for one skill, whatever names they give.
const A = ".agents/skills/k/SKILL.md";
const C = ".claude/skills/k/SKILL.md";
const S = "sub/.agents/skills/k/SKILL.md";
test.each([
  ["the first copy", [`one ${C}`], [`one ${C} *`, `two ${A} *`], [], []],
  ["the copy under another name", [`two ${A}`], [`one ${C} *`, `two ${A} *`], [], []],
  ["a folder elsewhere", [`two ${S}`], [`one ${C} *`, `two ${A} *`], [`two (${S})`], [`one (${C})`, `two (${A})`]],
  ["both copies", [`one ${C}`, `two ${A}`], [`one ${C} *`, `two ${A} *`], [`two (${A})`], []],
])("Cursor CLI skill drift: %s", (_, harness, resolver, onlyHarness, onlyResolver) => {
  const named = (spec: string) => {
    const [name = "", path, mark] = spec.split(" ");
    return { name, path, ...(mark && { oneOf: true }) };
  };
  bunExpect(skillDrift(harness.map(named), resolver.map(named), copiesKeyOf("cursor-cli"))).toEqual({
    onlyHarness,
    onlyResolver,
  });
});
