import { expect, test } from "bun:test";
import type { Exchange } from "#shared/contract/index.ts";
import { segmentCodex } from "./segment.ts";

const WORK = "/run/work";

const SKILL = "Output:\n---\nname: refunds\ndescription: Refunds\n---\nCall refund().";

const request = (cmd: string, output = SKILL): Exchange => ({
  seq: 0,
  session: "s",
  protocol: "responses",
  path: "/v1/responses",
  retries: 0,
  headers: {},
  body: {
    input: [
      { type: "message", role: "user", content: [{ type: "input_text", text: "Refund order 123." }] },
      { type: "function_call", name: "exec_command", call_id: "c1", arguments: JSON.stringify({ cmd }) },
      { type: "function_call_output", call_id: "c1", output },
    ],
  },
});

// Codex loads a skill by reading its SKILL.md through the shell: that output is the skill's body.
test.each<[string, string, string[], string?]>([
  ["cat by absolute path", `cat '${WORK}/.agents/skills/refunds/SKILL.md'`, ["loaded:.agents/skills/refunds"]],
  ["sed by relative path", "sed -n '1,200p' .agents/skills/refunds/SKILL.md", ["loaded:.agents/skills/refunds"]],
  ["a read of something else", "cat src/refunds/refund.ts", [], SKILL],
  ["a search that names the file", "find . -path '*/refunds/SKILL.md'", [], "./.agents/skills/refunds/SKILL.md"],
  ["a read that failed", "sed -n '1,200p' .codex/skills/refunds/SKILL.md", [], "sed: No such file or directory"],
  ["a patch of the file", "apply_patch <<'PATCH'\n*** Update File: .agents/skills/refunds/SKILL.md", [], "Success."],
])("%s", (_, cmd, loaded, output = SKILL) => {
  const skills = segmentCodex(request(cmd, output), WORK).filter((segment) => segment.component === "skills");
  expect(skills.map((segment) => segment.id)).toEqual(loaded);
});

// The deferred namespaces Codex lists, a server without instructions on a bare line (0.174.0).
test.each<[string, string[]]>([
  ["- mcp__github: Issues of the payments repositories.", ["github"]],
  ["- mcp__my_docs", ["my_docs"]],
  ["- multi_agent_v1: Tools for spawning and managing sub-agents.", []],
])("<tools> line %s", (line, servers) => {
  const text = `<tools>\nDeferred tool namespaces:\n${line}\n</tools>`;
  const exchange = {
    ...request("cat x"),
    body: { input: [{ type: "message", role: "developer", content: [{ type: "input_text", text }] }] },
  };
  const mcp = segmentCodex(exchange, WORK).filter((segment) => segment.component === "mcp");
  expect(mcp.map((segment) => [segment.id, segment.deferred])).toEqual(servers.map((server) => [server, true]));
});

// The schemas a tool search brought in stay in the input, in the shape of the request's own tools (0.171
// `ResponseItem::ToolSearchOutput`): an MCP server's tools arrive as its namespace.
test("a tool search's answer counts as the MCP tools it found", () => {
  const found = {
    type: "tool_search_output",
    call_id: "s1",
    status: "completed",
    execution: "client",
    tools: [{ type: "namespace", name: "mcp__jira", tools: [{ name: "search", description: "Find issues" }] }],
  };
  const exchange = { ...request("cat x"), body: { input: [found] } };
  const mcp = segmentCodex(exchange, WORK).filter((segment) => segment.component === "mcp");
  expect(mcp.map((segment) => segment.id)).toEqual(["jira/search"]);
});

// A code-mode model has only `exec`: it reads the file through `tools.exec_command` in a script, and the answer
// comes as the `input_text` items the script printed.
test("a code-mode model reads a skill through exec", () => {
  const script = `const r = await tools.exec_command({cmd:"cat ${WORK}/.agents/skills/refunds/SKILL.md"});\ntext(r.output);`;
  const exchange = request("unused");
  exchange.body["input"] = [
    { type: "message", role: "user", content: [{ type: "input_text", text: "Refund order 123." }] },
    { type: "custom_tool_call", name: "exec", call_id: "c1", input: script },
    {
      type: "custom_tool_call_output",
      call_id: "c1",
      output: [
        { type: "input_text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" },
        { type: "input_text", text: SKILL },
      ],
    },
  ];
  const ids = segmentCodex(exchange, WORK)
    .filter((one) => one.component === "skills")
    .map((one) => one.id);
  expect(ids).toEqual(["loaded:.agents/skills/refunds"]);
});
