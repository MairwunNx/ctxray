import type { McpServer, McpTool } from "#shared/contract/index.ts";
import { withoutCanaries } from "./canary.ts";
import type { Count, LoadoutInput } from "./loadout.ts";
import type { Segment } from "./model.ts";
import { isOwnServer } from "./own.ts";

const serverOf = (id: string) => id.split("/")[0] as string;

// The wire names a server the way the model calls it: Codex sends `my-docs` as `mcp__my_docs`. Such a name
// belongs to the server the shim heard under its own.
const callable = (name: string) => name.replace(/[^a-zA-Z0-9_]/g, "_");
// A tool whose wire name only the harness can split goes to the server and tool the shim heard under it.
const toShim = (segment: Segment, known: readonly string[], named: ReadonlyMap<string, string>): Segment => {
  const exact = segment.wire === undefined ? undefined : named.get(segment.wire);
  if (exact !== undefined) return { ...segment, id: exact };
  const wire = serverOf(segment.id);
  const own = known.includes(wire) ? wire : known.find((name) => callable(name) === wire);
  return own === undefined || own === wire ? segment : { ...segment, id: own + segment.id.slice(wire.length) };
};

// The MCP servers of a request and their tools: the names the wire shows, the schemas the shim heard. A schema
// the harness itself sent, inline or on a probe, counts as the harness sent it.
export const mcpOf = (input: LoadoutInput, count: Count) => {
  const known = Object.keys(input.servers);
  const { mcpName } = input;
  const named = new Map(
    mcpName
      ? Object.entries(input.servers).flatMap(([server, record]) =>
          record.tools.map((tool) => [mcpName(server, tool.name), `${server}/${tool.name}`] as const),
        )
      : [],
  );
  const mcp = (segments: readonly Segment[]) =>
    segments.filter((segment) => segment.component === "mcp").map((segment) => toShim(segment, known, named));
  const wire = mcp(input.segments);
  const revealed = mcp(input.revealed ?? []);
  const sent = [...wire, ...revealed];
  const names = new Set([...sent.map((segment) => serverOf(segment.id)), ...Object.keys(input.servers)]);
  const servers: McpServer[] = [...names].sort().map((name) => {
    const version = input.servers[name]?.info?.version;
    return { name, ...(version && { version }), ...(isOwnServer(name) && { own: true }) };
  });
  const tools: McpTool[] = [];
  const byMcpServer: Record<string, number> = {};
  for (const { name, own } of servers) {
    const record = input.servers[name];
    const inline = (tool: string) => wire.some((segment) => segment.id === `${name}/${tool}` && !segment.deferred);
    const shown = (tool: string) => revealed.find((segment) => segment.id === `${name}/${tool}`);
    const schemas = record?.tools ?? [];
    for (const schema of schemas) {
      const probed = shown(schema.name);
      tools.push({
        server: name,
        name: schema.name,
        deferred: !inline(schema.name),
        ...(own && { own }),
        tokens: probed ? count(withoutCanaries(probed.text)) : count(JSON.stringify(schema)),
      });
    }
    for (const segment of sent.filter((one) => one.id.startsWith(`${name}/`))) {
      const tool = segment.id.slice(name.length + 1);
      if (!tools.some((known) => known.server === name && known.name === tool)) {
        tools.push({
          server: name,
          name: tool,
          deferred: segment.deferred === true,
          ...(own && { own }),
          tokens: count(withoutCanaries(segment.text)),
        });
      }
    }
    // ctxray's own server is listed, but not counted: totals leave ctxray out.
    if (own) continue;
    const instructions = record?.instructions ? count(record.instructions) : 0;
    byMcpServer[name] = tools
      .filter((tool) => tool.server === name)
      .reduce((sum, tool) => sum + tool.tokens, instructions);
  }
  return { servers, tools, byMcpServer };
};
