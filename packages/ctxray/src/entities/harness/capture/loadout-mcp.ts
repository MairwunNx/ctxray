import type { McpServer, McpTool } from "#shared/contract/index.ts";
import { withoutCanaries } from "./canary.ts";
import type { Count, LoadoutInput } from "./loadout.ts";
import type { Segment } from "./model.ts";
import { isOwnServer } from "./own.ts";

const serverOf = (id: string) => id.split("/")[0] as string;

// The wire names a server the way the model calls it: Codex sends `my-docs` as `mcp__my_docs`. Such a name
// belongs to the server the shim heard under its own.
const callable = (name: string) => name.replace(/[^a-zA-Z0-9_]/g, "_");
// Servers whose names differ only in characters the harness replaces, like `my docs` and `my_docs`, give their
// tools one wire name. The harness sends one of the two, and its description tells whose it is.
type Named = ReadonlyMap<string, readonly { id: string; description: string | undefined }[]>;
type Lost = { server: string; tool: string };
const describes = (text: string, description: string | undefined) =>
  description !== undefined && (text.includes(description) || text.includes(JSON.stringify(description).slice(1, -1)));
// Every segment that carries a wire name counts: a bare name in Claude Code's deferred list goes to whoever's
// schema a probe brought for it.
const ownersOf = (segments: readonly Segment[], named: Named) => {
  const owners = new Map<string, string>();
  for (const [wire, candidates] of named) {
    const texts = segments.filter((segment) => segment.wire === wire).map((segment) => segment.text);
    const told = candidates.filter((one) => texts.some((text) => describes(text, one.description)));
    const owner = told.length === 1 ? told[0] : candidates[0];
    if (owner) owners.set(wire, owner.id);
  }
  return owners;
};

// A tool whose wire name only the harness can split goes to the server and tool the shim heard under it.
const toShim = (segment: Segment, known: readonly string[], owners: ReadonlyMap<string, string>): Segment => {
  const exact = segment.wire === undefined ? undefined : owners.get(segment.wire);
  if (exact !== undefined) return { ...segment, id: exact };
  const wire = serverOf(segment.id);
  const own = known.includes(wire) ? wire : known.find((name) => callable(name) === wire);
  return own === undefined || own === wire ? segment : { ...segment, id: own + segment.id.slice(wire.length) };
};

// A deferred server's two texts: the lines of the request that name its tools, and what loads once the model asks.
export type DeferredMcp = { listed: string; loaded: string };

// Of tools that share a wire name, the model gets the one the harness sent. Each of the others, by its id, to that one.
const shadowsOf = (named: Named, sent: readonly Segment[]) => {
  const lost = new Map<string, Lost>();
  for (const candidates of named.values()) {
    const winner = candidates.find((one) => sent.some((segment) => segment.id === one.id))?.id;
    if (candidates.length < 2 || winner === undefined) continue;
    const server = serverOf(winner);
    for (const { id } of candidates) if (id !== winner) lost.set(id, { server, tool: winner.slice(server.length + 1) });
  }
  return lost;
};

// The MCP servers of a request and their tools: the names the wire shows, the schemas the shim heard. A schema
// the harness itself sent, inline or on a probe, counts as the harness sent it.
export const mcpOf = (input: LoadoutInput, count: Count) => {
  const known = Object.keys(input.servers);
  const { mcpName } = input;
  const named = new Map<string, { id: string; description: string | undefined }[]>();
  for (const [server, record] of mcpName ? Object.entries(input.servers) : []) {
    for (const tool of record.tools) {
      const wire = mcpName?.(server, tool.name) ?? "";
      named.set(wire, [...(named.get(wire) ?? []), { id: `${server}/${tool.name}`, description: tool.description }]);
    }
  }
  const all = [...input.segments, ...(input.revealed ?? [])].filter((segment) => segment.component === "mcp");
  const owners = ownersOf(all, named);
  const mcp = (segments: readonly Segment[]) =>
    segments.filter((segment) => segment.component === "mcp").map((segment) => toShim(segment, known, owners));
  const wire = mcp(input.segments);
  const revealed = mcp(input.revealed ?? []);
  const sent = [...wire, ...revealed];
  const shadows = shadowsOf(named, sent);
  const names = new Set([...sent.map((segment) => serverOf(segment.id)), ...Object.keys(input.servers)]);
  const servers: McpServer[] = [...names].sort().map((name) => {
    const version = input.servers[name]?.info?.version;
    return { name, ...(version && { version }), ...(isOwnServer(name) && { own: true }) };
  });
  const tools: McpTool[] = [];
  const byMcpServer: Record<string, number> = {};
  const deferred: Record<string, DeferredMcp> = {};
  for (const { name, own } of servers) {
    const record = input.servers[name];
    const inline = (tool: string) => wire.some((segment) => segment.id === `${name}/${tool}` && !segment.deferred);
    const shown = (tool: string) => revealed.find((segment) => segment.id === `${name}/${tool}`);
    const schemas = record?.tools ?? [];
    const loaded: string[] = [];
    for (const schema of schemas) {
      // A tool another server's took the name of never reaches the model: it costs nothing and loads never.
      const shadowedBy = shadows.get(`${name}/${schema.name}`);
      if (shadowedBy) {
        tools.push({ server: name, name: schema.name, shadowedBy, ...(own && { own }), tokens: 0 });
        continue;
      }
      const probed = shown(schema.name);
      const text = probed ? withoutCanaries(probed.text) : JSON.stringify(schema);
      loaded.push(text);
      tools.push({
        server: name,
        name: schema.name,
        deferred: !inline(schema.name),
        ...(own && { own }),
        tokens: count(text),
      });
    }
    for (const segment of sent.filter((one) => one.id.startsWith(`${name}/`))) {
      const tool = segment.id.slice(name.length + 1);
      if (!tools.some((known) => known.server === name && known.name === tool)) {
        loaded.push(withoutCanaries(segment.text));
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
    const mine = tools.filter((tool) => tool.server === name && !tool.shadowedBy);
    byMcpServer[name] = mine.reduce((sum, tool) => sum + tool.tokens, instructions);
    if (mine.length > 0 && mine.every((tool) => tool.deferred)) {
      const listed = wire.filter((segment) => segment.deferred && serverOf(segment.id) === name);
      deferred[name] = {
        listed: listed.map((segment) => withoutCanaries(segment.text)).join("\n"),
        loaded: [...loaded, ...(record?.instructions ? [record.instructions] : [])].join("\n"),
      };
    }
  }
  return { servers, tools, byMcpServer, deferred };
};

// The servers whose every tool waits for the model to ask, by name: for the provider to count both texts.
export const deferredMcpOf = (input: LoadoutInput) => mcpOf(input, () => 0).deferred;
