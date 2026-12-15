import { MCP_PREFIX } from "../mcp-names.ts";

// How each harness names an MCP tool for the model, read from its build: characters outside its alphabet
// turn into `_`, and a name past the provider's length limit gets cut its own way.
const safe = (name: string) => name.replace(/[^a-zA-Z0-9_-]/g, "_");

// Claude Code: `mcp__jira__create_issue`, a dash kept.
export const doubleUnderscore = (server: string, tool: string) => `mcp__${safe(server)}__${safe(tool)}`;

// Codex: `mcp__jira__create_issue` too, but a dash and every other character outside [a-zA-Z0-9_] turn into `_`,
// in the server and in the tool: `my-docs`'s `find-page` is `find_page` in `mcp__my_docs` (0.174.0).
const word = (name: string) => name.replace(/[^a-zA-Z0-9_]/g, "_");
export const codexName = (server: string, tool: string) => `mcp__${word(server)}__${word(tool)}`;

// Cursor CLI: `mcp_jira_create_issue`, past 64 characters the first 57 and 7 hex digits of its SHA-256.
export const cursorName = (server: string, tool: string) => {
  const name = `mcp_${safe(server)}_${safe(tool)}`;
  if (name.length <= 64) return name;
  return name.slice(0, 57) + new Bun.CryptoHasher("sha256").update(name).digest("hex").slice(0, 7);
};

// Gemini CLI: `mcp_jira_create_issue`, but `mcp_docs`'s `find` is `mcp_docs_find`: no second `mcp_` (0.73.0).
// Past 63 characters the first 30, `...`, and the last 30.
export const geminiName = (server: string, tool: string) => {
  let name = `${MCP_PREFIX["gemini-cli"](server)}${tool}`.replace(/[^a-zA-Z0-9_\-.:]/g, "_");
  if (/^[^a-zA-Z_]/.test(name)) name = `_${name}`;
  return name.length > 63 ? `${name.slice(0, 30)}...${name.slice(-30)}` : name;
};

// OpenCode: `jira_create_issue`, no prefix.
export const opencodeName = (server: string, tool: string) => `${safe(server)}_${safe(tool)}`;
