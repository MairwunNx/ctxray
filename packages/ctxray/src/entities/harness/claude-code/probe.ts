import type { Exchange, Json, Step } from "#shared/contract/index.ts";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import { doubleUnderscore } from "../capture/mcp-name.ts";
import type { Segment } from "../capture/model.ts";
import { segmentClaudeCode } from "./segment.ts";

const toolsOf = (request: Exchange) => (Array.isArray(request.body["tools"]) ? (request.body["tools"] as Json[]) : []);
const messagesOf = (request: Exchange) =>
  Array.isArray(request.body["messages"]) ? (request.body["messages"] as Json[]) : [];

const askedBefore = (request: Exchange) =>
  messagesOf(request).some(
    (message) =>
      Array.isArray(message["content"]) &&
      (message["content"] as Json[]).some((block) => block["type"] === "tool_use" && block["name"] === "ToolSearch"),
  );

// Names two or more servers give their tools: `my docs` and `my_docs` both list `mcp__my_docs__find`.
const sharedNames = (servers: Readonly<Record<string, ServerRecord>>) => {
  const owners = new Map<string, number>();
  for (const [server, record] of Object.entries(servers)) {
    for (const tool of record.tools) {
      const wire = doubleUnderscore(server, tool.name);
      owners.set(wire, (owners.get(wire) ?? 0) + 1);
    }
  }
  return new Set([...owners].filter(([, count]) => count > 1).map(([wire]) => wire));
};

// With tool search on, Claude Code lists a deferred MCP tool by its name alone, and two servers can share that
// name: which one's tool it holds, only its schema tells. `ToolSearch select:<names>` makes it send the schemas
// in the next request (2.1.346). Only a shared name needs it, and only once.
export const probeStep = (request: Exchange, servers: Readonly<Record<string, ServerRecord>>): Step | undefined => {
  if (!toolsOf(request).some((tool) => tool["name"] === "ToolSearch") || askedBefore(request)) return undefined;
  const shared = sharedNames(servers);
  const names = segmentClaudeCode(request, "")
    .filter((segment) => segment.component === "mcp" && segment.deferred && segment.wire !== undefined)
    .map((segment) => segment.wire as string)
    .filter((wire, at, all) => shared.has(wire) && all.indexOf(wire) === at);
  if (names.length === 0) return undefined;
  return { call: { name: "ToolSearch", input: { query: `select:${names.join(",")}` } } };
};

// The schemas the search loaded: Claude Code adds each to `tools[]`, still deferred.
export const probeFound = (request: Exchange, work: string): Segment[] =>
  segmentClaudeCode({ ...request, body: { tools: toolsOf(request) } }, work).filter(
    (segment) => segment.component === "mcp",
  );
