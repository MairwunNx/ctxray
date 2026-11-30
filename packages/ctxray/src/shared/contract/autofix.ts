import { z } from "zod";
import { Budget } from "./budget.ts";
import { HarnessId } from "./harness.ts";
import { LintRule } from "./lint.ts";

// An MCP server the fixing harness gets on top of its own tools, in one shape for every harness: ctxray writes it
// the way each harness reads it.
export const AutofixMcp = z.union([
  z.strictObject({
    command: z.string().min(1).describe("The executable that starts the server over stdio"),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
  }),
  z.strictObject({
    url: z.string().url().describe("An MCP server over HTTP"),
    headers: z.record(z.string(), z.string()).optional(),
  }),
]);
export type AutofixMcp = z.output<typeof AutofixMcp>;

export const AutofixPrompt = z
  .strictObject({
    file: z.string().optional().describe("A Markdown file with your prompt, relative to this config"),
    text: z.string().optional().describe("Your prompt inline, in place of `file`"),
    mode: z
      .enum(["append", "replace"])
      .optional()
      .describe("`append` adds your prompt to the built-in one, `replace` uses it instead and needs {{findings}}"),
    rules: z
      .partialRecord(LintRule, z.string())
      .optional()
      .describe("Your hint for a check, in place of the built-in one"),
  })
  .describe("The prompt the fixing harness gets");
export type AutofixPrompt = z.output<typeof AutofixPrompt>;

// `ctxray fix --ai`: a harness fixes what ctxray found and no fix without a model takes.
export const Autofix = z
  .strictObject({
    harness: HarnessId.optional().describe(
      "The harness that fixes, claude-code by default. Its version comes from ctxray.lock",
    ),
    model: z.string().optional().describe("The model it runs with, the harness's own default otherwise"),
    provider: z.string().optional().describe("Model provider, for harnesses that support several"),
    upstream: z.string().optional().describe("The LLM gateway, the config's `upstream` by default"),
    apiKeyEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .optional()
      .describe("The name of the environment variable that holds the key, never the key itself"),
    headers: z
      .record(z.string(), z.string())
      .optional()
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the syntax a header takes a variable in
      .describe("Headers the gateway needs. ${NAME} in a value takes it from the environment"),
    ca: z.array(z.string()).optional().describe("PEM files with extra CA certificates, relative to this config"),
    rules: z.array(LintRule).optional().describe("The checks to fix, every one a model can fix by default"),
    maxFindings: z.number().int().positive().optional().describe("At most this many findings a run, 20 by default"),
    maxRounds: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Fix, check again, and fix what's left, at most this many times: 3 by default"),
    budget: Budget.optional().describe("Stop once the run cost this much: 1,000,000 tokens by default"),
    paths: z
      .array(z.string())
      .optional()
      .describe("What the harness may change, as .gitignore patterns: the agent's files by default"),
    allowIgnore: z.boolean().optional().describe("Let the harness add ctxray-ignore comments"),
    projectConfig: z
      .boolean()
      .optional()
      .describe("Let the project's own MCP servers and hooks into the run that fixes, off by default"),
    prompt: AutofixPrompt.optional(),
    mcp: z.record(z.string(), AutofixMcp).optional().describe("MCP servers for the harness that fixes"),
    skills: z
      .array(z.string())
      .optional()
      .describe("Skill folders for the harness that fixes, relative to this config"),
  })
  .describe("ctxray fix --ai");
export type Autofix = z.output<typeof Autofix>;
