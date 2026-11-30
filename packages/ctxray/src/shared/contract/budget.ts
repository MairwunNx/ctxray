import { z } from "zod";

export const usd = z.number().nonnegative();
export const Price = z
  .strictObject({
    input: usd.describe("US dollars per million input tokens"),
    output: usd.describe("US dollars per million output tokens"),
    cacheRead: usd.optional().describe("Per million cached input tokens, the input price if unset"),
    cacheWrite: usd.optional().describe("Per million tokens written to the cache, the input price if unset"),
  })
  .describe("What a model costs");
export type Price = z.output<typeof Price>;

export const Budget = z
  .strictObject({
    usd: usd.optional().describe("Stop sending to the real model once the run cost this much"),
    tokens: z.number().int().positive().optional().describe("Stop once the run used this many tokens"),
  })
  .describe("Limits of a run with the real backend");
export type Budget = z.output<typeof Budget>;
