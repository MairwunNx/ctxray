import { expect, test } from "bun:test";
import { join } from "node:path";
import type { Exchange, Json } from "#shared/contract/index.ts";
import { probeFound, probeStep } from "./probe.ts";

const PAYLOADS = join(import.meta.dir, "../../../../fixtures/payloads");

const request = (body: Json): Exchange => ({
  seq: 0,
  session: "s",
  protocol: "responses",
  path: "/v1/responses",
  retries: 0,
  headers: {},
  body,
});

const developer = (text: string) => ({ type: "message", role: "developer", content: [{ type: "input_text", text }] });
const namespaces = (...lines: string[]) =>
  developer(`<tools>\nDeferred tool namespaces:\n${lines.join("\n")}\n</tools>`);
const SEARCH = { type: "tool_search", execution: "client" };

// The query names the deferred MCP servers by the words of their names: Codex finds nothing for an empty query
// or for `my_docs`, and every tool of `my-docs` for `my docs` (0.174.0).
test.each<[string, Json, string | undefined]>([
  [
    "two servers",
    { tools: [SEARCH], input: [namespaces("- mcp__github: Issues.", "- mcp__jira: Tickets.")] },
    "github jira",
  ],
  ["a name Codex made safe", { tools: [SEARCH], input: [namespaces("- mcp__my_docs")] }, "my docs"],
  [
    "words two servers share, once",
    { tools: [SEARCH], input: [namespaces("- mcp__docs_a", "- mcp__docs_b")] },
    "docs a b",
  ],
  ["no MCP server deferred", { tools: [SEARCH], input: [namespaces("- multi_agent_v1: Sub-agents.")] }, undefined],
  ["no tool_search tool", { tools: [], input: [namespaces("- mcp__jira: Tickets.")] }, undefined],
  [
    "a search already answered",
    { tools: [SEARCH], input: [namespaces("- mcp__jira"), { type: "tool_search_output", call_id: "c1", tools: [] }] },
    undefined,
  ],
])("%s", (_, body, query) => {
  const step = probeStep(request(body));
  if (query === undefined) return expect(step).toBeUndefined();
  expect(step).toEqual({
    item: { type: "tool_search_call", execution: "client", arguments: { query, limit: 10_000 } },
  });
});

test("the recorded first request of Codex asks for both servers of the fixture", async () => {
  const first = (await Bun.file(join(PAYLOADS, "codex-0.json")).json()) as Exchange;
  expect(probeStep(first)).toMatchObject({ item: { arguments: { query: "github jira" } } });
});

const schema = (name: string, description: string) => ({
  type: "function",
  name,
  description,
  strict: false,
  defer_loading: true,
  parameters: { type: "object", properties: { repo: { type: "string" } }, required: ["repo"] },
});

// The answer as Codex 0.174.0 sends it on the next request: one namespace per server, its tools inside.
const answered = request({
  input: [
    developer("You are Codex."),
    { type: "tool_search_call", call_id: "c1", execution: "client", arguments: { query: "github jira" } },
    {
      type: "tool_search_output",
      call_id: "c1",
      status: "completed",
      execution: "client",
      tools: [
        { type: "namespace", name: "mcp__jira", description: "Tickets.", tools: [schema("search_issues", "JQL.")] },
        {
          type: "namespace",
          name: "mcp__github",
          description: "Issues.",
          tools: [schema("create_issue", "Open."), schema("list_pulls", "List.")],
        },
      ],
    },
  ],
});

test("the schemas a search answered with are the deferred MCP tools, as Codex sent them", () => {
  const found = probeFound(answered, "/run/work");
  expect(found.map((segment) => [segment.id, segment.deferred])).toEqual([
    ["jira/search_issues", true],
    ["github/create_issue", true],
    ["github/list_pulls", true],
  ]);
  expect(JSON.parse(found[0]?.text ?? "")).toEqual(schema("search_issues", "JQL."));
});

test.each<[string, Json[]]>([
  ["no search in the request", [developer("You are Codex.")]],
  ["a search that found nothing", [{ type: "tool_search_output", call_id: "c1", tools: [] }]],
])("%s finds nothing", (_, input) => {
  expect(probeFound(request({ input }), "/run/work")).toEqual([]);
});
