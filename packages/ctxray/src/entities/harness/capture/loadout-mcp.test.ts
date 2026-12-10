import { expect, test } from "bun:test";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import type { LoadoutInput } from "./loadout.ts";
import { mcpOf } from "./loadout-mcp.ts";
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

test("a server costs its probed schemas and its instructions", () => {
  expect(mcp([probed]).byMcpServer).toEqual({ jira: 300 + "Tickets.".length });
});
