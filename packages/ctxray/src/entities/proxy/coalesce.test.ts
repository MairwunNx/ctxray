import { expect, test } from "bun:test";
import { coalesceStream } from "./coalesce.ts";

const sse = (events: object[], tail = "") =>
  events.map((event) => `data: ${JSON.stringify(event)}`).join("\n\n") + (tail ? `\n\n${tail}` : "");
const chat = (args: string) => ({
  choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: args } }] } }],
});
const anthropic = (json: string) => ({
  type: "content_block_delta",
  index: 1,
  delta: { type: "input_json_delta", partial_json: json },
});
const responses = (delta: string) => ({ type: "response.function_call_arguments.delta", item_id: "fc_1", delta });

const at = (value: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>((inner, key) => (inner as Record<string | number, unknown> | undefined)?.[key], value);

// A model streams a path in bits: each format joins them into the first piece and empties the rest.
test.each<[string, (bit: string) => object, (event: unknown) => unknown]>([
  ["Chat Completions", chat, (event) => at(event, "choices", 0, "delta", "tool_calls", 0, "function", "arguments")],
  ["Anthropic", anthropic, (event) => at(event, "delta", "partial_json")],
  ["Responses", responses, (event) => at(event, "delta")],
])("%s joins a streamed path", (_, make, read) => {
  const bits = ['{"path":"/tmp/ct', "xray-run-Ab", '12/work/SKILL.md"}'];
  const out = coalesceStream(sse(bits.map(make), "data: [DONE]"));
  const events = out
    .split("\n\n")
    .filter((block) => block !== "data: [DONE]")
    .map((block) => JSON.parse(block.slice(6)));
  expect(events.map(read)).toEqual([bits.join(""), "", ""]);
  expect(out.endsWith("data: [DONE]")).toBe(true);
});

test("separate tool calls and text stay apart", () => {
  const two = { choices: [{ index: 0, delta: { tool_calls: [{ index: 1, function: { arguments: "b" } }] } }] };
  const text = { choices: [{ index: 0, delta: { content: "hi" } }] };
  const out = coalesceStream(sse([chat("a"), two, text, chat("c")]));
  expect(out.split("\n\n").map((block) => JSON.parse(block.slice(6)))).toEqual([chat("ac"), two, text, chat("")]);
});

test("an event line and a non-JSON body pass as they are", () => {
  const body = `event: content_block_delta\ndata: ${JSON.stringify(anthropic("x"))}\n\n: keep-alive`;
  expect(coalesceStream(body)).toBe(body);
});
