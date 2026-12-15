import { expect, test } from "bun:test";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import type { LoadoutInput } from "./loadout.ts";
import { mcpOf } from "./loadout-mcp.ts";
import { geminiName } from "./mcp-name.ts";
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

test("a server costs its probed schemas and its instructions", () => {
  expect(mcp([probed]).byMcpServer).toEqual({ jira: 300 + "Tickets.".length });
});
