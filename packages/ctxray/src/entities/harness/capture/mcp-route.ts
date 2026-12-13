import type { McpVars } from "./mcp-vars.ts";
import type { LaunchContext } from "./model.ts";

// One MCP server as a harness config writes it. ctxray changes only how the harness reaches it.
export type McpEntry = Record<string, unknown>;

// A local server starts behind the shim, a remote one goes through the proxy: either way ctxray hears every
// message. Commands come split (`command` and `args`: Claude Code, Cursor, Gemini CLI, Codex) or as one array
// (OpenCode). Remote ones carry `url`, or `httpUrl` in Gemini CLI.
// The entry keeps its shape, so the harness takes or refuses it as it would without ctxray: args reach the shim
// as written, a number among them included (Cursor CLI then loads no server of the file, Claude Code drops the
// server, OpenCode the whole config). Args that aren't a list can't follow the shim's own, so that server starts
// as written, and the harness judges it too.
// The proxy reaches the url the harness would: `expand` fills in its variables the harness's way (TASK-39). A url
// that is still no URL after that stays as written, and the harness fails on it as it would without ctxray. The
// variables the entry names join the run's environment (TASK-43).
export const routeEntry = async (
  { shim, remote }: Pick<LaunchContext, "shim" | "remote">,
  name: string,
  entry: McpEntry,
  { expand, refer }: Pick<McpVars, "expand" | "refer">,
): Promise<McpEntry> => {
  refer(entry);
  const routed: McpEntry = { ...entry };
  for (const key of ["url", "httpUrl"]) {
    const url = entry[key];
    if (typeof url !== "string") continue;
    const target = expand(url);
    if (URL.canParse(target)) routed[key] = remote(name, target);
  }
  const { command, args } = entry;
  if (Array.isArray(command) && command.length > 0) {
    routed["command"] = await shim(name, command);
  } else if (typeof command === "string" && (args === undefined || Array.isArray(args))) {
    const [wrapped = command, ...rest] = await shim(name, [command, ...(args ?? [])]);
    routed["command"] = wrapped;
    routed["args"] = rest;
  }
  return routed;
};

export const routeAll = async (
  context: Pick<LaunchContext, "shim" | "remote">,
  servers: Record<string, McpEntry>,
  vars: Pick<McpVars, "expand" | "refer">,
): Promise<Record<string, McpEntry>> => {
  const routed: Record<string, McpEntry> = {};
  for (const [name, entry] of Object.entries(servers)) routed[name] = await routeEntry(context, name, entry, vars);
  return routed;
};
