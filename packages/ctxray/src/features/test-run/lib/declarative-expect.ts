import type { Bound, ListExpect, LoadoutExpect, LoadsExpect } from "#shared/contract/index.ts";
import type { Threshold } from "#shared/stats/index.ts";
import { expect } from "./expect.ts";
import { anyOf, nothing, only, type Target } from "./selectors.ts";
import type { Tokens } from "./tokens.ts";

// A list's expectations as the DSL's matchers: `include` is toInclude, `exclude` is .not.toInclude.
export const checkList = (actual: unknown, list: ListExpect | undefined) => {
  if (!list) return;
  if (list.include) expect(actual).toInclude(list.include);
  if (list.exclude) for (const id of list.exclude) expect(actual).not.toInclude(id);
  if (list.equal) expect(actual).toEqual(list.equal);
};

export const checkBound = (actual: number, bound: Bound | undefined) => {
  if (!bound) return;
  if (bound.lessThan !== undefined) expect(actual).toBeLessThan(bound.lessThan);
  if (bound.atMost !== undefined) expect(actual).toBeLessThanOrEqual(bound.atMost);
  if (bound.moreThan !== undefined) expect(actual).toBeGreaterThan(bound.moreThan);
  if (bound.atLeast !== undefined) expect(actual).toBeGreaterThanOrEqual(bound.atLeast);
};

type Thresholds = { min?: Threshold | undefined; max?: Threshold | undefined };

// Each key of `loads` or `lists` is one check, the way the DSL writes it.
export const checkLoads = (
  actual: unknown,
  verb: "loads" | "lists",
  wanted: LoadsExpect | undefined,
  { min, max }: Thresholds = {},
) => {
  if (!wanted) return;
  const checks: [Target, boolean][] = [
    ...(wanted.include ? [[wanted.include, false] as [Target, boolean]] : []),
    ...(wanted.exclude ? [[wanted.exclude, true] as [Target, boolean]] : []),
    ...(wanted.only ? [[only(wanted.only), false] as [Target, boolean]] : []),
    ...(wanted.anyOf ? [[anyOf(wanted.anyOf), false] as [Target, boolean]] : []),
    ...(wanted.nothing ? [[nothing(), false] as [Target, boolean]] : []),
  ];
  for (const [target, negated] of checks) {
    const matcher = negated ? expect(actual).not : expect(actual);
    matcher[verb](target, negated ? max : min);
  }
};

type Viewed = { commands: unknown; tokens: Tokens };

// What a loadout of L3, L4, or L5 should hold.
export const checkLoadout = (loadout: Viewed, wanted: LoadoutExpect) => {
  checkLoads(loadout, "loads", wanted.loads);
  checkLoads(loadout, "lists", wanted.lists);
  checkList(loadout.commands, wanted.commands);
  checkBound(loadout.tokens(), wanted.tokens?.total);
  for (const [of, bound] of Object.entries(wanted.tokens?.of ?? {})) checkBound(loadout.tokens(of), bound);
  if (wanted.snapshot) expect(loadout).toMatchLoadoutSnapshot();
};
