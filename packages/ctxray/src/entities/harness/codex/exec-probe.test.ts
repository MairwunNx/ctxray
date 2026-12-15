import { expect, test } from "bun:test";
import type { Exchange, Json } from "#shared/contract/index.ts";
import { probeFound, probeStep } from "./probe.ts";

const request = (input: Json[]): Exchange => ({
  seq: 0,
  session: "s",
  protocol: "responses",
  path: "/v1/responses",
  retries: 0,
  headers: {},
  body: { input },
});

// A code-mode request of Codex 0.177.4 (gpt-6.1-sol): no `tools`, the `exec` tool in `additional_tools`.
const EXEC = { type: "additional_tools", tools: [{ type: "namespace", name: "functions", tools: [] }] };
const listed = (...lines: string[]) => ({
  type: "message",
  role: "developer",
  content: [{ type: "input_text", text: `<tools>\nDeferred tool namespaces:\n${lines.join("\n")}\n</tools>` }],
});
const START = [EXEC, listed("- goals: Goals.", "- mcp__github: Issues.", "- mcp__jira")];

const tool = (name: string, description = `${name} does it.`) => JSON.stringify({ name, description });
const HEADER = "Script completed\nWall time 0.0 seconds\nOutput:\n";
// One page as Codex answers it: its header, a text item per tool, and the items past its limit as one line.
const page = (from: number, texts: string[], omitted = 0, id = `c${from}`): Json[] => {
  const step = probeStep(request(START)) as { call: { input: string } };
  const input = step.call.input.replace("from 0", `from ${from}`).replace("slice(0)", `slice(${from})`);
  const items = [HEADER, ...texts, ...(omitted > 0 ? [`[omitted ${omitted} text items ...]`] : [])];
  return [
    { type: "custom_tool_call", call_id: id, name: "exec", input },
    { type: "custom_tool_call_output", call_id: id, output: items.map((text) => ({ type: "input_text", text })) },
  ];
};

const fromOf = (input: Json[]) => {
  const step = probeStep(request(input)) as { call?: { name: string; freeform: boolean; input: string } } | undefined;
  if (!step?.call) return undefined;
  expect(step.call).toMatchObject({ name: "exec", freeform: true });
  expect(step.call.input).toStartWith('// @exec: {"max_output_tokens": 1000000}\n');
  return Number(/slice\((\d+)\)/.exec(step.call.input)?.[1]);
};

// Codex keeps about 12k tokens of one answer and drops the rest: the probe asks again from where it stopped.
test.each<[string, Json[], number | undefined]>([
  ["the first request", START, 0],
  ["no MCP server deferred", [EXEC, listed("- goals: Goals.")], undefined],
  ["a page Codex cut", [...START, ...page(0, [tool("mcp__github__a"), tool("mcp__github__b")], 5)], 2],
  [
    "the second page Codex cut",
    [...START, ...page(0, [tool("mcp__github__a")], 2), ...page(1, [tool("mcp__github__b")], 1)],
    2,
  ],
  ["the last page", [...START, ...page(0, [tool("mcp__github__a"), tool("mcp__jira__b")])], undefined],
  ["a cut page that printed nothing", [...START, ...page(0, [], 3)], undefined],
  [
    "an exec of the model's own",
    [...START, { type: "custom_tool_call", call_id: "m", name: "exec", input: "text(1)" }],
    0,
  ],
])("%s", (_, input, from) => {
  expect(fromOf(input)).toBe(from);
});

test("the pages give every MCP tool, as Codex printed it, under its wire name", () => {
  const create = tool("mcp__github__create_issue", "Open an issue.\n\nexec tool declaration:\n```ts\n…\n```");
  const input = [
    ...START,
    ...page(0, [create, tool("mcp__a__b__c")], 2),
    ...page(2, [tool("mcp__jira__search_issues"), '{"name":"mcp__jira__huge","descr …12 tokens truncated… }']),
  ];
  const found = probeFound(request(input), "/run/work");
  expect(found.map(({ id, wire, deferred }) => [id, wire, deferred])).toEqual([
    ["github/create_issue", "mcp__github__create_issue", true],
    ["a/b__c", "mcp__a__b__c", true],
    ["jira/search_issues", "mcp__jira__search_issues", true],
  ]);
  expect(found[0]?.text).toBe(create);
});

test.each<[string, Json[]]>([
  ["no probe yet", START],
  [
    "an exec of the model's own",
    [...START, ...page(0, [tool("mcp__github__a")]).map((item) => ({ ...item, input: "text(1)" }))],
  ],
  ["a page without MCP tools", [...START, ...page(0, [tool("exec_command")])]],
])("%s finds nothing", (_, input) => {
  expect(probeFound(request(input), "/run/work")).toEqual([]);
});
