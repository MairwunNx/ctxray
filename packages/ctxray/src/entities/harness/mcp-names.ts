import { type McpDeclaration, type Problem, problem } from "./inventory.ts";

// What the model sees before each tool of an MCP server, with the characters the harness doesn't take turned
// into `_` (Claude Code 2.1.337, Gemini CLI 0.72.1, OpenCode 1.19.6). Codex has rules of its own: codex/mcp-names.ts.
export const MCP_PREFIX = {
  "claude-code": (name: string) => `mcp__${name.replace(/[^a-zA-Z0-9_-]/g, "_")}__`,
  // Gemini CLI adds `mcp_` only to a name that doesn't start with it already, so `docs` and `mcp_docs` meet.
  "gemini-cli": (name: string) => `${name.startsWith("mcp_") ? "" : "mcp_"}${name}_`.replace(/[^a-zA-Z0-9_.:-]/g, "_"),
  opencode: (name: string) => `${name.replace(/[^a-zA-Z0-9_-]/g, "_")}_`,
} as const;

export type McpHarness = keyof typeof MCP_PREFIX;

// A config file and the key that holds its servers, like `.mcp.json` and `mcpServers`.
export type McpFile = { path: string; text: string; section: string };

// The line of a server's key in a JSON config: the first one after the line that opens its section.
export const lineOf = ({ text, section }: McpFile, name: string) => {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.includes(JSON.stringify(section)));
  const key = JSON.stringify(name);
  const index = lines.findIndex(
    (line, at) => at > start && line.trimStart().startsWith(key) && /^\s*:/.test(line.trimStart().slice(key.length)),
  );
  return index === -1 ? undefined : index + 1;
};

// `mcp-name`: two servers of one file whose tools reach the model under one prefix. Of two tools with the same
// name the model gets one, and which server's changes from run to run. The other tools of both stay.
export const mcpMergeProblems = (
  harness: McpHarness,
  title: string,
  servers: readonly McpDeclaration[],
  file: McpFile,
): Problem[] => {
  const prefix = MCP_PREFIX[harness];
  const enabled = servers.filter((server) => server.enabled);
  return enabled.flatMap(({ name }) => {
    const other = enabled.find((one) => one.name !== name && prefix(one.name) === prefix(name));
    if (!other) return [];
    const params = { harness: title, name, other: other.name, wire: prefix(name) };
    return [problem("lint.mcpNameMerged", "warning", file.path, params, lineOf(file, name))];
  });
};

// `mcp-name`: Claude Code reads the server of `mcp__<server>__<tool>` in a permission rule up to the first `__`
// (2.1.337). A server that reaches the model as `a__b` or `e_` gets its tools denied by a rule for `mcp__a`
// or `mcp__e`, and `mcp__a__b` doesn't allow them.
export const mcpUnderscoreProblems = (servers: readonly McpDeclaration[], file: McpFile): Problem[] =>
  servers
    .filter((server) => server.enabled)
    .flatMap(({ name }) => {
      const wire = MCP_PREFIX["claude-code"](name).slice(0, -2);
      const head = `${wire}__`.slice(0, `${wire}__`.indexOf("__", "mcp__".length));
      if (head === wire) return [];
      return [problem("lint.mcpNameUnderscore", "warning", file.path, { name, wire, head }, lineOf(file, name))];
    });
