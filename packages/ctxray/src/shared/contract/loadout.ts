import { z } from "zod";
import { Activation } from "./activation.ts";
import { CaptureMode, HarnessInfo } from "./harness.ts";

export const LOADOUT_SCHEMA_VERSION = 1;

export const Component = z.enum(["system", "rules", "skills", "mcp", "commands", "tools"]);
export type Component = z.infer<typeof Component>;

const tokens = z.number().int().nonnegative().describe("Tokens, counted as `tokens.method` says");

export const SystemSection = z.object({
  id: z.string().describe("Stable id within the snapshot, the key into `provenance`"),
  title: z.string().optional(),
  tokens,
});
export type SystemSection = z.infer<typeof SystemSection>;

export const RuleEntry = z.object({
  path: z.string().describe("Path relative to the project root"),
  activation: Activation,
  reason: z.string().describe("Why it loaded, like `glob:**/payments/**/*.kt` or `nested:app/src/Charge.kt`"),
  tokens,
});
export type RuleEntry = z.infer<typeof RuleEntry>;

export const SkillEntry = z.object({
  name: z.string(),
  path: z.string().describe("Its SKILL.md relative to the project root, empty for the harness's own skills"),
  builtin: z.boolean().optional().describe("Shipped with the harness, not found in the project"),
  own: z.boolean().optional().describe("Part of ctxray's own plugin: listed, but left out of every total"),
  listing: z
    .enum(["shortened", "name-only", "omitted"])
    .optional()
    .describe("What the harness's listing budget left of it: a cut description, the name alone, or nothing"),
  oneOf: z
    .boolean()
    .optional()
    .describe(
      "One of several copies the harness takes for one skill, by name or, in Cursor CLI, by folder: it lists only one of them, and chance picks which",
    ),
  tokens,
});
export type SkillEntry = z.infer<typeof SkillEntry>;

export const McpServer = z.object({
  name: z.string(),
  version: z.string().optional(),
  own: z.boolean().optional().describe("Part of ctxray's own plugin: listed, but left out of every total"),
});
export type McpServer = z.infer<typeof McpServer>;
export const McpTool = z.object({
  server: z.string(),
  name: z.string(),
  deferred: z.boolean().optional().describe("Listed by name only: the schema loads when the model asks for it"),
  shadowedBy: z
    .object({ server: z.string(), tool: z.string() })
    .optional()
    .describe(
      "Never reaches the model: the harness gives this tool the name of another server's, and sends that one instead. Its tokens are 0",
    ),
  own: z.boolean().optional().describe("Part of ctxray's own plugin: listed, but left out of every total"),
  tokens: tokens.describe("Tokens of its name, description, and schema, as they load"),
});
export type McpTool = z.infer<typeof McpTool>;

export const CommandEntry = z.object({
  name: z.string(),
  path: z.string().optional(),
  own: z.boolean().optional().describe("Part of ctxray's own plugin: listed, but left out of every total"),
});
export type CommandEntry = z.infer<typeof CommandEntry>;

export const TokenSummary = z.object({
  total: tokens,
  byComponent: z.partialRecord(Component, tokens),
  byMcpServer: z
    .record(z.string(), tokens)
    .describe("What each MCP server costs once its tools load: schemas and instructions, deferred or not"),
  byMcpServerListed: z
    .record(z.string(), tokens)
    .optional()
    .describe(
      "Exact counts only: what each deferred MCP server costs in the request itself, where its tools show by name",
    ),
  exact: z.boolean().describe("True only when a provider counted the tokens; false for any local estimate"),
  method: z.string().describe("`provider:<api>` or `local:<tokenizer>`"),
  framing: tokens
    .optional()
    .describe("Exact counts only: what no component owns, like the conversation and the tool-use preamble"),
  own: tokens.optional().describe("What ctxray's own plugin costs, left out of `total` and the other sums"),
});

export const Provenance = z.object({
  source: z.string().describe("The file the chunk came from"),
  reason: z.string(),
  evidence: z.enum(["static", "marker", "fingerprint", "canary"]).describe("How ctxray tied the chunk to its file"),
});
export type Provenance = z.infer<typeof Provenance>;

export const LoadoutSnapshot = z.object({
  schemaVersion: z.literal(LOADOUT_SCHEMA_VERSION),
  harness: HarnessInfo,
  mode: CaptureMode,
  system: z.array(SystemSection),
  rules: z.array(RuleEntry),
  skills: z.object({
    listed: z.array(SkillEntry).describe("Skills the model sees by name and description"),
    loaded: z.array(SkillEntry).describe("Skills whose body got into the context"),
  }),
  mcp: z.object({ servers: z.array(McpServer), tools: z.array(McpTool) }),
  commands: z.array(CommandEntry),
  tokens: TokenSummary,
  provenance: z.record(z.string(), Provenance).describe("Chunk id (`system:<id>`, `rule:<path>`, …) to its source"),
  duplicates: z
    .array(z.object({ path: z.string(), sameAs: z.string().optional() }))
    .optional()
    .describe("Files that reach the model twice: sent again, or the same text as `sameAs`"),
});
export type LoadoutSnapshot = z.infer<typeof LoadoutSnapshot>;

// A loadout as the diff sees it, captured or static: its pieces by component and their tokens.
export type LoadoutPieces = {
  total: number;
  byComponent: Partial<Record<Component, number>>;
  items: Record<Component, { id: string; tokens: number }[]>;
};
