import type { HarnessId } from "#shared/contract/index.ts";

// What a harness makes of the variables in the url of a remote MCP server, from the environment it runs in.
// ctxray gives the proxy the address the harness itself would reach (TASK-39, checked on Claude Code 2.1.337,
// Cursor CLI 2026.12.04, Gemini CLI 0.72.1, OpenCode 1.19.6, and Codex 0.174.0). Headers need nothing: the
// harness fills them in itself, and the proxy passes them on.
export type Expand = (text: string) => string;
type Env = Readonly<Record<string, string | undefined>>;

// `${VAR}` and `${VAR:-default}`, Cursor CLI also `${env:VAR}`. The default stands in only for a variable that
// isn't set, an empty one stays empty. A variable that isn't set and has no default stays as written.
const braces =
  (env: Env, prefix: boolean): Expand =>
  (text) =>
    text.replace(/\$\{([^}]+?)(?::-([^}]*))?\}/g, (match, name: string, fallback?: string) => {
      const value = env[prefix ? name.replace(/^env:/, "") : name];
      return value ?? fallback ?? match;
    });

// Gemini CLI's resolveEnvVarsInString: `$VAR` too, and the default also stands in for an empty variable.
const gemini =
  (env: Env): Expand =>
  (text) =>
    text.replace(
      /\$(?:(\w+)|\{([^}]+?)(?::-([^}]*))?\})/g,
      (match, bare?: string, braced?: string, fallback?: string) => {
        const value = env[bare ?? braced ?? ""];
        if (value !== undefined && (value !== "" || fallback === undefined)) return value;
        return fallback ?? match;
      },
    );

// OpenCode: `{env:VAR}` anywhere in the file, empty when the variable isn't set.
const opencode =
  (env: Env): Expand =>
  (text) =>
    text.replace(/\{env:([^}]+)\}/g, (_, name: string) => env[name] ?? "");

// Codex takes the url as written: its variables go only into headers (`env_http_headers`, `bearer_token_env_var`).
export const expandFor = (harness: HarnessId, env: Env): Expand => {
  switch (harness) {
    case "claude-code":
      return braces(env, false);
    case "cursor-cli":
      return braces(env, true);
    case "gemini-cli":
      return gemini(env);
    case "opencode":
      return opencode(env);
    case "codex":
      return (text) => text;
  }
};
