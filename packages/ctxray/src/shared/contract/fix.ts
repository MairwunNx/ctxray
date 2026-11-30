import { z } from "zod";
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
});
export type FixResult = z.infer<typeof FixResult>;
