import { expect, test } from "bun:test";
import type { UserConfig } from "#shared/contract/index.ts";
import { finalizeConfig } from "./config.ts";

// Unless the config names a count, an L6 test makes the fewest runs that can prove its thresholds.
test.each<[string, UserConfig, { min: number; max: number; runs: number }]>([
  ["no activate", {}, { min: 0.8, max: 0.2, runs: 16 }],
  ["a stricter min", { activate: { min: 0.9 } }, { min: 0.9, max: 0.2, runs: 35 }],
  ["a count of its own", { activate: { runs: 8 } }, { min: 0.8, max: 0.2, runs: 8 }],
])("L6 defaults with %s", (_, config, activate) => {
  expect(finalizeConfig(config, {}, []).activate).toEqual(activate);
});

test.each<[string, UserConfig, Record<string, string>, number]>([
  ["one session at a time by default", {}, {}, 1],
  ["the config raises it", { concurrency: 4 }, {}, 4],
  ["CTXRAY_CONCURRENCY beats the config", { concurrency: 4 }, { CTXRAY_CONCURRENCY: "2" }, 2],
  ["a CTXRAY_CONCURRENCY that isn't a count is ignored", { concurrency: 4 }, { CTXRAY_CONCURRENCY: "0" }, 4],
])("concurrency: %s", (_, config, env, concurrency) => {
  expect(finalizeConfig(config, env, []).concurrency).toBe(concurrency);
});

test.each<[string, UserConfig, Record<string, string>, { tokens: number; globs: number }]>([
  ["defaults", {}, {}, { tokens: 32, globs: 200_000 }],
  ["the config sets both", { cache: { tokens: 8, globs: 50_000 } }, {}, { tokens: 8, globs: 50_000 }],
  ["0 is a setting, not a missing one", { cache: { tokens: 0, globs: 0 } }, {}, { tokens: 0, globs: 0 }],
  [
    "the variables beat the config",
    { cache: { tokens: 8 } },
    { CTXRAY_CACHE_TOKENS: "0", CTXRAY_CACHE_GLOBS: "1000" },
    { tokens: 0, globs: 1000 },
  ],
  [
    "a variable that isn't a number is ignored",
    { cache: { globs: 7 } },
    { CTXRAY_CACHE_GLOBS: "many" },
    { tokens: 32, globs: 7 },
  ],
])("cache: %s", (_, config, env, cache) => {
  expect(finalizeConfig(config, env, []).cache).toEqual(cache);
});
