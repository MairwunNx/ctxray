import type { Autofix, AutofixMcp, Budget, HarnessId, LintRule } from "#shared/contract/index.ts";

// The agent's files of every harness, as .gitignore patterns: what the harness that fixes may change by default.
export const AGENT_PATHS: readonly string[] = [
  "CLAUDE.md",
  "AGENTS.md",
  "AGENTS.override.md",
  "GEMINI.md",
  ".cursorrules",
  ".mcp.json",
  "opencode.json",
  "opencode.jsonc",
  ".claude/",
  ".agents/",
  ".codex/",
  ".cursor/",
  ".gemini/",
  ".opencode/",
];

// `ctxray fix --ai` with every default filled in. Paths are absolute by now: the loader resolved them against
// the config that named them.
export type AutofixSettings = {
  readonly harness: HarnessId;
  readonly model: string | undefined;
  readonly provider: string | undefined;
  readonly upstream: string | undefined;
  readonly apiKeyEnv: string | undefined;
  readonly headers: Readonly<Record<string, string>>;
  readonly ca: readonly string[];
  readonly rules: readonly LintRule[] | undefined; // every rule a model can fix when unset
  readonly maxFindings: number;
  readonly maxRounds: number;
  readonly budget: Budget;
  readonly paths: readonly string[];
  readonly allowIgnore: boolean;
  readonly projectConfig: boolean;
  readonly prompt: {
    readonly file: string | undefined;
    readonly text: string | undefined;
    readonly mode: "append" | "replace";
    readonly rules: Readonly<Partial<Record<LintRule, string>>>;
  };
  readonly mcp: Readonly<Record<string, AutofixMcp>>;
  readonly skills: readonly string[];
};

export const DEFAULT_FIX_BUDGET: Budget = { tokens: 1_000_000 };

export const resolveAutofix = (input: Autofix | undefined, upstream: string | undefined): AutofixSettings => ({
  harness: input?.harness ?? "claude-code",
  model: input?.model,
  provider: input?.provider,
  upstream: input?.upstream ?? upstream,
  apiKeyEnv: input?.apiKeyEnv,
  headers: input?.headers ?? {},
  ca: input?.ca ?? [],
  rules: input?.rules,
  maxFindings: input?.maxFindings ?? 20,
  maxRounds: input?.maxRounds ?? 3,
  budget: input?.budget?.usd === undefined && input?.budget?.tokens === undefined ? DEFAULT_FIX_BUDGET : input.budget,
  paths: input?.paths ?? AGENT_PATHS,
  allowIgnore: input?.allowIgnore === true,
  projectConfig: input?.projectConfig === true,
  prompt: {
    file: input?.prompt?.file,
    text: input?.prompt?.text,
    mode: input?.prompt?.mode ?? "append",
    rules: input?.prompt?.rules ?? {},
  },
  mcp: input?.mcp ?? {},
  skills: input?.skills ?? [],
});
