import type { Exchange, Json, Step } from "#shared/contract/index.ts";
import type { Segment } from "../capture/model.ts";

// A code-mode model reaches deferred MCP tools through `exec`, whose `ALL_TOOLS` holds each tool's name,
// description, and TypeScript declaration. Codex keeps at most about 12k tokens of one `exec` answer whatever
// `max_output_tokens` asks for, and drops the text items past that as `[omitted N text items ...]` (0.177.4).
// One item per tool, then, and the next page starts where Codex stopped.
const PRAGMA = '// @exec: {"max_output_tokens": 1000000}';
const MARK = "// ctxray: MCP schemas from ";
const script = (from: number) =>
  `${PRAGMA}\n${MARK}${from}\n` +
  `ALL_TOOLS.filter((tool) => tool.name.startsWith("mcp__")).slice(${from}).forEach((tool) => text(JSON.stringify(tool)));`;
const OMITTED = /^\[omitted \d+ text items/;

const itemsOf = (request: Exchange) => (Array.isArray(request.body["input"]) ? (request.body["input"] as Json[]) : []);
const texts = (output: unknown): string[] =>
  Array.isArray(output) ? (output as Json[]).map((part) => String(part["text"] ?? "")) : [String(output ?? "")];

// Each page the probe got: where it started, the items it printed, and whether Codex dropped the rest.
const pagesOf = (request: Exchange) => {
  const items = itemsOf(request);
  return items.flatMap((call) => {
    const input = call["type"] === "custom_tool_call" && call["name"] === "exec" ? String(call["input"]) : "";
    const from = input.startsWith(`${PRAGMA}\n${MARK}`)
      ? Number.parseInt(input.split("\n")[1]?.slice(MARK.length) ?? "", 10)
      : Number.NaN;
    const answer = items.find(
      (item) => item["type"] === "custom_tool_call_output" && item["call_id"] === call["call_id"],
    );
    if (Number.isNaN(from) || !answer) return [];
    // The first item is Codex's own header: `Script completed\nWall time …\nOutput:\n`.
    const printed = texts(answer["output"]).slice(1);
    const cut = printed.length > 0 && OMITTED.test(printed.at(-1) as string);
    return [{ from, printed: cut ? printed.slice(0, -1) : printed, cut }];
  });
};

export const execStep = (request: Exchange, servers: number): Step | undefined => {
  const pages = pagesOf(request);
  const last = pages.at(-1);
  if (servers === 0 || (last && !last.cut) || (last && last.printed.length === 0)) return undefined;
  const from = last ? last.from + last.printed.length : 0;
  return { call: { name: "exec", freeform: true, input: script(from) } };
};

const parsed = (text: string): Json | undefined => {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
  } catch {
    return undefined; // a single tool past Codex's limit, cut in the middle
  }
};

// The MCP tools the pages printed, each as the model would read it. `mcp__a__b__c` splits two ways: the wire
// name lets the loadout match it to the server the shim heard.
export const execFound = (request: Exchange): Segment[] =>
  pagesOf(request).flatMap(({ printed }) =>
    printed.flatMap((text) => {
      const name = String(parsed(text)?.["name"] ?? "");
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      return mcp ? [{ component: "mcp" as const, id: `${mcp[1]}/${mcp[2]}`, text, deferred: true, wire: name }] : [];
    }),
  );
