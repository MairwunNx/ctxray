import { CAPTURE_ADAPTERS } from "#entities/harness/index.ts";
import type { Contents } from "./contents.ts";
import type { Run } from "./runs.ts";
import type { CellScope } from "./scope.ts";

// The MCP servers and tools a run called, by the name the harness gives them: a tool the last request listed
// by its exact name, any other call by its server's prefix.
const mcpCalls = (run: Run, scope: CellScope) => {
  const adapter = CAPTURE_ADAPTERS[scope.harness];
  if (!adapter) return [];
  const naming = adapter.mcpName;
  const listed = new Map(
    (run.snapshot?.mcp.tools ?? [])
      .filter((tool) => !tool.shadowedBy)
      .map((tool) => [naming(tool.server, tool.name), `${tool.server}/${tool.name}`]),
  );
  const servers = [
    ...new Set([
      ...(run.snapshot?.mcp.servers ?? []).map((server) => server.name),
      ...scope.inventory.mcp.map((server) => server.name),
    ]),
  ];
  return run.tools.flatMap((call) => {
    const through = adapter.mcpOf?.(call);
    if (through) return [`${through.server}/${through.tool}`];
    const exact = listed.get(call.name);
    if (exact) return [exact];
    const server = servers.find((name) => call.name.startsWith(naming(name, "")));
    return server ? [`${server}/${call.name.slice(naming(server, "").length)}`] : [];
  });
};

// One run of L6 or L7 as the checks see it: the rules and skill bodies that reached the model, and the MCP
// servers and tools the agent called.
export const contentsOfRun = (run: Run, scope: CellScope): Contents => {
  const { snapshot } = run;
  const tools = [...new Set(mcpCalls(run, scope))];
  return {
    rules:
      snapshot?.rules.map(({ path, activation }) => ({ path, activation })) ??
      run.rules.map((path) => ({ path, activation: undefined })),
    loaded: run.skills.map(({ name, path }) => ({ name, path })),
    listed: (snapshot?.skills.listed ?? []).map(({ name, path }) => ({ name, path })),
    servers: [...new Set(tools.map((tool) => tool.split("/")[0] as string))],
    tools,
    diff: false,
  };
};
