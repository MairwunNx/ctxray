import { expect } from "./expect.ts";
import type { TestOptions } from "./model.ts";
import type { Runs } from "./runs.ts";
import { nothing, only } from "./selectors.ts";

type Routes = NonNullable<TestOptions["routes"]>;

// After the body: the prompts of each target load it and nothing else on demand, the prompts of `null` nothing.
// Prompts with one target share its runs and its rate.
export const checkRoutes = (runs: Runs, routes: Routes) => {
  const byTarget = new Map<string, { target: Routes[string]; prompts: string[] }>();
  for (const [prompt, target] of Object.entries(routes)) {
    const key = JSON.stringify(target);
    const group = byTarget.get(key) ?? { target, prompts: [] };
    group.prompts.push(prompt);
    byTarget.set(key, group);
  }
  for (const { target, prompts } of byTarget.values()) {
    expect(runs.of(prompts)).loads(target === null ? nothing() : only(target));
  }
};
