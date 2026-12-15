import { expect, test } from "bun:test";
import type { Exchange, Json } from "#shared/contract/index.ts";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import type { LoadoutInput } from "../capture/loadout.ts";
import { mcpOf } from "../capture/loadout-mcp.ts";
import { doubleUnderscore } from "../capture/mcp-name.ts";
import { probeFound, probeStep } from "./probe.ts";
import { segmentClaudeCode } from "./segment.ts";

const request = (body: Json): Exchange => ({
  seq: 0,
  session: "s",
  protocol: "anthropic",
  path: "/v1/messages",
  retries: 0,
  headers: {},
  body,
});

const SEARCH = { name: "ToolSearch", description: "Fetches full schema definitions for deferred tools." };
const listing = (...names: string[]) => ({
  role: "user",
  content: [
    {
      type: "text",
      text: `<system-reminder>\nThe following deferred tools are now available via ToolSearch.\n${names.join("\n")}\n</system-reminder>`,
    },
  ],
});
const shim = (...servers: [string, string][]) =>
  Object.fromEntries(
    servers.map(([server, tool]) => [
      server,
      {
        info: undefined,
        instructions: undefined,
        calls: [],
        tools: [{ name: tool, description: `${tool} in ${server}`, inputSchema: {} }],
      },
    ]),
  ) as Record<string, ServerRecord>;

const PAIRS: [string, string][] = [
  ["my docs", "my_docs"],
  ["my@docs", "my_docs"],
  ["dök", "d_k"],
];

// Claude Code 2.1.346 lists one name for both servers' `find`: the probe selects it, and only it.
test.each(PAIRS)("%s and %s: the probe selects the shared name", (one, other) => {
  const wire = doubleUnderscore(other, "find");
  const first = request({ tools: [SEARCH], messages: [listing(wire, "mcp__jira__search", "Read")] });
  const servers = { ...shim([one, "find"], [other, "find"]), ...shim(["jira", "search"]) };
  expect(probeStep(first, servers)).toEqual({ call: { name: "ToolSearch", input: { query: `select:${wire}` } } });
});

test.each<[string, Json, Record<string, ServerRecord>]>([
  ["no shared name", { tools: [SEARCH], messages: [listing("mcp__jira__search")] }, shim(["jira", "search"])],
  [
    "no ToolSearch tool",
    { tools: [], messages: [listing("mcp__my_docs__find")] },
    shim(["my docs", "find"], ["my_docs", "find"]),
  ],
  [
    "a search already asked",
    {
      tools: [SEARCH],
      messages: [
        listing("mcp__my_docs__find"),
        { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "ToolSearch", input: {} }] },
      ],
    },
    shim(["my docs", "find"], ["my_docs", "find"]),
  ],
])("%s: no probe", (_, body, servers) => {
  expect(probeStep(request(body), servers)).toBeUndefined();
});

// Whichever server's schema the search brings, the other server's `find` is the one the model never gets.
test.each(PAIRS.flatMap(([one, other]) => [[one, other, one] as const, [one, other, other] as const]))(
  "%s and %s, %s's schema sent: the other one is lost",
  (one, other, winner) => {
    const wire = doubleUnderscore(other, "find");
    const first = request({ tools: [SEARCH], messages: [listing(wire)] });
    const loaded = { name: wire, description: `find in ${winner}`, input_schema: {}, defer_loading: true };
    const revealed = probeFound(request({ tools: [SEARCH, loaded], messages: [] }), "/w");
    expect(revealed.map((segment) => [segment.wire, segment.deferred])).toEqual([[wire, true]]);
    const input = {
      segments: segmentClaudeCode(first, "/w"),
      revealed,
      servers: shim([one, "find"], [other, "find"]),
      mcpName: doubleUnderscore,
    } as unknown as LoadoutInput;
    const loser = winner === one ? other : one;
    const { tools } = mcpOf(input, (text) => text.length);
    expect(tools.find((tool) => tool.server === winner)).toMatchObject({ deferred: true });
    expect(tools.find((tool) => tool.server === loser)).toMatchObject({
      tokens: 0,
      shadowedBy: { server: winner, tool: "find" },
    });
  },
);
