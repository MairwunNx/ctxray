import { expect, test } from "bun:test";
import type { McpTool } from "#shared/contract/index.ts";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import type { LoadoutInput } from "./loadout.ts";
import { mcpOf } from "./loadout-mcp.ts";
import { doubleUnderscore, geminiName, opencodeName } from "./mcp-name.ts";
import type { Segment } from "./model.ts";

const count = (text: string) => text.length;

const servers: Record<string, ServerRecord> = {
  jira: { tools: [{ name: "search_issues", inputSchema: { type: "object" } }], instructions: "Tickets." },
} as unknown as Record<string, ServerRecord>;
const SHIM = JSON.stringify(servers["jira"]?.tools?.[0]).length;

const deferredJira: Segment = { component: "mcp", id: "jira", text: "- mcp__jira: Tickets.", deferred: true };
const probed: Segment = { component: "mcp", id: "jira/search_issues", text: "x".repeat(300), deferred: true };
const unheard: Segment = { component: "mcp", id: "docs/find", text: "y".repeat(40), deferred: true };

const mcp = (revealed?: Segment[]) =>
  mcpOf({ segments: [deferredJira], servers, ...(revealed && { revealed }) } as unknown as LoadoutInput, count);

// A probe's schema is what the harness sends once the model asks: it counts over the shim's tools/list.
test.each<[string, Segment[] | undefined, Record<string, [boolean, number]>]>([
  ["no probe: the shim's schema", undefined, { "jira/search_issues": [true, SHIM] }],
  ["the schema the harness sent", [probed], { "jira/search_issues": [true, 300] }],
  ["a tool the shim never heard", [probed, unheard], { "docs/find": [true, 40], "jira/search_issues": [true, 300] }],
])("%s", (_, revealed, expected) => {
  const { tools } = mcp(revealed);
  const seen = Object.fromEntries(tools.map((tool) => [`${tool.server}/${tool.name}`, [tool.deferred, tool.tokens]]));
  expect(seen).toEqual(expected);
});

// Codex sends `my-docs` as `mcp__my_docs`: one server, under the name the shim heard.
test.each<[string, string]>([
  ["the name as it is", "my-docs"],
  ["the name the model calls", "my_docs"],
])("a deferred tool named by %s", (_, wire) => {
  const shim = { "my-docs": { tools: [{ name: "find", inputSchema: {} }] } } as unknown as Record<string, ServerRecord>;
  const revealed: Segment[] = [{ component: "mcp", id: `${wire}/find`, text: "z".repeat(50), deferred: true }];
  const segments: Segment[] = [{ component: "mcp", id: wire, text: `- mcp__${wire}`, deferred: true }];
  const { servers: found, tools } = mcpOf({ segments, servers: shim, revealed } as unknown as LoadoutInput, count);
  expect(found.map((server) => server.name)).toEqual(["my-docs"]);
  expect(tools.map((tool) => [tool.server, tool.name, tool.tokens])).toEqual([["my-docs", "find", 50]]);
});

// Gemini CLI's `mcp_docs_find` and `mcp_MCP_zz_find` split at the first `_` guess `docs` and `MCP`: the wire
// name goes to the server the shim heard, and without the naming the guess stays.
test.each<[string, string, string, boolean, string]>([
  ["mcp_docs", "docs/find", "mcp_docs_find", true, "mcp_docs"],
  ["MCP_zz", "MCP/zz_find", "mcp_MCP_zz_find", true, "MCP_zz"],
  ["my_docs", "my/docs_find", "mcp_my_docs_find", true, "my_docs"],
  ["mcp_docs", "docs/find", "mcp_docs_find", false, "docs,mcp_docs"],
])("Gemini CLI's %s as %s", (server, id, wire, naming, expected) => {
  const shim = { [server]: { tools: [{ name: "find", inputSchema: {} }] } } as unknown as Record<string, ServerRecord>;
  const segments: Segment[] = [{ component: "mcp", id, text: "z".repeat(50), wire }];
  const input = { segments, servers: shim, ...(naming && { mcpName: geminiName }) } as unknown as LoadoutInput;
  const { servers: found, tools } = mcpOf(input, count);
  expect(found.map((one) => one.name).join(",")).toBe(expected);
  if (naming) expect(tools.map((tool) => [tool.server, tool.name, tool.deferred])).toEqual([[server, "find", false]]);
});

// Two servers whose names the harness turns into one, like `my docs` and `my_docs`: each keeps its tools, and
// the one tool name they share goes to the server whose description the harness sent. The other server's tool
// never reaches the model: it is lost to that one, neither deferred nor counted.
const NAMINGS = { "Claude Code": doubleUnderscore, "Gemini CLI": geminiName, OpenCode: opencodeName };
test.each(
  Object.entries(NAMINGS).flatMap(([harness, naming]) =>
    [
      ["my docs", "my_docs"],
      ["my@docs", "my_docs"],
      ["dök", "d_k"],
    ].map(([one = "", other = ""]) => [harness, one, other, naming] as const),
  ),
)("%s keeps %s and %s apart", (_, one, other, naming) => {
  const record = (server: string, tool: string) => ({
    tools: [
      { name: "find", description: `find in ${server}`, inputSchema: {} },
      { name: tool, description: `only ${server}`, inputSchema: {} },
    ],
  });
  const shim = { [one]: record(one, "only_one"), [other]: record(other, "only_other") };
  const sent = (server: string, tool: string): Segment => ({
    component: "mcp",
    id: `guess/${tool}`,
    text: JSON.stringify({
      name: naming(server, tool),
      description: `${tool === "find" ? "find in" : "only"} ${server}`,
    }),
    wire: naming(server, tool),
  });
  const segments = [sent(one, "only_one"), sent(other, "only_other"), sent(other, "find")];
  const input = { segments, servers: shim, mcpName: naming } as unknown as LoadoutInput;
  const { servers: found, tools, byMcpServer, deferred } = mcpOf(input, count);
  expect(found.map((server) => server.name)).toEqual([one, other].sort());
  const shown = (tool: McpTool) =>
    `${tool.server}/${tool.name}${tool.deferred ? " deferred" : ""}${tool.shadowedBy ? ` lost to ${tool.shadowedBy.server}/${tool.shadowedBy.tool}` : ""}`;
  expect(tools.map(shown).sort()).toEqual(
    [`${one}/find lost to ${other}/find`, `${one}/only_one`, `${other}/find`, `${other}/only_other`].sort(),
  );
  const cost = (server: string, tool: string) =>
    JSON.stringify(shim[server]?.tools.find((one) => one.name === tool)).length;
  expect(byMcpServer).toEqual({
    [one]: cost(one, "only_one"),
    [other]: cost(other, "find") + cost(other, "only_other"),
  });
  expect(deferred).toEqual({});
});

// Claude Code with tool search lists both shared tools by one name: the model can ask for one of them, and the
// other server's tool isn't deferred, it is lost.
test("a shared name in the deferred list", () => {
  const shim = {
    "my docs": { tools: [{ name: "find", description: "a", inputSchema: {} }] },
    my_docs: { tools: [{ name: "find", description: "b", inputSchema: {} }] },
  } as unknown as Record<string, ServerRecord>;
  const listed: Segment = {
    component: "mcp",
    id: "my_docs/find",
    text: "mcp__my_docs__find",
    deferred: true,
    wire: "mcp__my_docs__find",
  };
  const input = { segments: [listed], servers: shim, mcpName: doubleUnderscore } as unknown as LoadoutInput;
  const { tools, deferred, byMcpServer } = mcpOf(input, count);
  const winner = tools.find((tool) => !tool.shadowedBy);
  const loser = tools.find((tool) => tool.shadowedBy);
  expect(winner?.deferred).toBe(true);
  expect(loser?.deferred).toBeUndefined();
  expect(loser).toMatchObject({ tokens: 0, shadowedBy: { server: winner?.server, tool: "find" } });
  expect(Object.keys(deferred)).toEqual([winner?.server ?? ""]);
  expect(byMcpServer[loser?.server ?? ""]).toBe(0);
});

// A server whose every tool waits for the model gives the provider two texts to count: the lines that name it,
// and what loads once the model asks. A server with a tool inline has neither.
test.each<[string, Segment[], Segment[] | undefined, Record<string, { listed: string; loaded: string }>]>([
  [
    "no probe",
    [deferredJira],
    undefined,
    { jira: { listed: deferredJira.text, loaded: `${JSON.stringify(servers["jira"]?.tools?.[0])}\nTickets.` } },
  ],
  ["a probe", [deferredJira], [probed], { jira: { listed: deferredJira.text, loaded: `${probed.text}\nTickets.` } }],
  ["an inline tool", [{ component: "mcp", id: "jira/search_issues", text: "{}" }], undefined, {}],
])("deferred texts: %s", (_, segments, revealed, expected) => {
  const input = { segments, servers, ...(revealed && { revealed }) } as unknown as LoadoutInput;
  expect(mcpOf(input, count).deferred).toEqual(expected);
});

test("a server costs its probed schemas and its instructions", () => {
  expect(mcp([probed]).byMcpServer).toEqual({ jira: 300 + "Tickets.".length });
});
