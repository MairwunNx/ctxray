import type { HarnessId } from "#shared/contract/index.ts";
import { type Expand, expandFor } from "./mcp-env.ts";
import type { McpEntry } from "./mcp-route.ts";
import type { LaunchContext } from "./model.ts";

type Env = Readonly<Record<string, string | undefined>>;

// How each harness names a variable inside a string of an MCP entry (TASK-39): Claude Code `${VAR}` and
// `${VAR:-default}`, Cursor CLI also `${env:VAR}`, Gemini CLI also `$VAR`, OpenCode `{env:VAR}`.
const PATTERNS: Record<HarnessId, RegExp | undefined> = {
  "claude-code": /\$\{([^}]+?)(?::-[^}]*)?\}/g,
  "cursor-cli": /\$\{(?:env:)?([^}]+?)(?::-[^}]*)?\}/g,
  "gemini-cli": /\$(?:(\w+)|\{([^}]+?)(?::-[^}]*)?\})/g,
  opencode: /\{env:([^}]+)\}/g,
  codex: undefined,
};

const strings = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(strings);
};

const named = (value: unknown) => (typeof value === "string" ? [value] : []);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const nameOf = (item: unknown) =>
  typeof item === "object" && item !== null ? (item as { name?: unknown }).name : item;

// Codex fills in no string: it reads variables by name, for a bearer token, headers, and the server's environment.
// An `env_vars` item is a name or a table with one (0.174.0).
const codexNames = (entry: McpEntry) => [
  ...named(entry["bearer_token_env_var"]),
  ...strings(entry["env_http_headers"]),
  ...[...list(entry["env_vars"]), ...list(entry["http_headers_helper_env_vars"])].flatMap((item) =>
    named(nameOf(item)),
  ),
];

// The variables an MCP entry names, the way its harness reads them.
export const namesIn = (harness: HarnessId, entry: McpEntry): string[] => {
  const pattern = PATTERNS[harness];
  if (pattern === undefined) return codexNames(entry);
  return strings(entry).flatMap((text) => [...text.matchAll(pattern)].map((match) => match[1] ?? match[2] ?? ""));
};

// The user's variables that reach a run: only the ones the routed MCP entries name (decision-10). `own` is the
// run's environment, which wins: a variable ctxray sets itself, like HOME, never comes from the user.
export type McpVars = { expand: Expand; refer: (entry: McpEntry) => void; env: () => Record<string, string> };

export const createMcpVars = (harness: HarnessId, own: Env, user: Env = {}): McpVars => {
  const names = new Set<string>();
  return {
    expand: expandFor(harness, { ...user, ...own }),
    refer: (entry) => {
      for (const name of namesIn(harness, entry)) names.add(name);
    },
    env: () => {
      const picked: Record<string, string> = {};
      for (const name of names) {
        const value = user[name];
        if (value !== undefined && !(name in own)) picked[name] = value;
      }
      return picked;
    },
  };
};

export const mcpVarsOf = (harness: HarnessId, { env, shell }: Pick<LaunchContext, "env" | "shell">) =>
  createMcpVars(harness, env, shell?.env);
