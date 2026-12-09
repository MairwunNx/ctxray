import { z } from "zod";
import { Budget } from "./budget.ts";
import { HarnessId } from "./harness.ts";
import { InspectedProblem } from "./inspection.ts";

export const FIX_SCHEMA_VERSION = 1;

export const FixFinding = InspectedProblem.extend({
  status: z
    .enum(["fixed", "left", "manual"])
    .describe("`fixed`: gone. `left`: the check has a fix that couldn't run here. `manual`: the check has none"),
  reason: z.string().optional().describe("Why it's left or needs a person, in the language of the run"),
  policy: z.string().optional().describe("The policy of L2 that failed, for a finding of L2"),
  harnesses: z.array(HarnessId).optional().describe("The harnesses that report it"),
});
export type FixFinding = z.infer<typeof FixFinding>;

// One block of lines a review can suggest replacing. Moves and the execute bit stay in the patch.
export const FixSuggestion = z.object({
  path: z.string(),
  startLine: z.number().int().positive().describe("The first line it replaces, in the file as it is now"),
  line: z.number().int().positive().describe("The last line it replaces"),
  replacement: z.string().describe("The new lines, each ending with \\n; empty deletes them"),
});
export type FixSuggestion = z.infer<typeof FixSuggestion>;

// What the model did with `--ai`, or with `--dry-run` what it would get and might cost.
export const FixAi = z.object({
  harness: HarnessId,
  model: z.string(),
  backend: z.enum(["real", "mock"]).describe("`mock` answers with the edits of a cassette"),
  rounds: z.number().int().nonnegative().optional().describe("Rounds the harness ran"),
  tokens: z.number().int().nonnegative().optional().describe("Tokens the model used"),
  usd: z.number().nonnegative().optional().describe("What the model cost, for a priced model"),
  stopped: z
    .enum(["done", "rounds", "budget", "failed"])
    .optional()
    .describe("Why it stopped: nothing left, `maxRounds`, the budget, or the harness failed"),
  prompt: z.string().optional().describe("With --dry-run: the prompt of the first round, redacted"),
  estimate: z
    .object({
      tokens: z.tuple([z.number(), z.number()]),
      usd: z.tuple([z.number(), z.number()]).optional(),
      budget: Budget.optional().describe("Where the budget stops the run"),
    })
    .optional()
    .describe("With --dry-run: a rough range of what the run costs"),
});
export type FixAi = z.infer<typeof FixAi>;

// What `ctxray fix --json` prints.
export const FixResult = z.object({
  schemaVersion: z.literal(FIX_SCHEMA_VERSION),
  dryRun: z.boolean().optional().describe("Nothing was written"),
  findings: z.array(FixFinding).optional(),
  changed: z.array(z.string()).optional().describe("The files the fixes write, move, or make executable"),
  suggestions: z.array(FixSuggestion).optional(),
  unsuggested: z
    .array(z.string())
    .optional()
    .describe("Changed files a suggestion can't carry: moves, modes, encodings, lines outside `--base`'s diff"),
  summary: z.string().optional().describe("The result in Markdown, for a review or a merge request"),
  ai: FixAi.optional().describe("Set with --ai"),
  brokenPolicies: z
    .array(z.object({ policy: z.string(), harness: z.string() }))
    .optional()
    .describe("Policies a harness breaks once the fixes give it the files the other harnesses read"),
});
export type FixResult = z.infer<typeof FixResult>;
