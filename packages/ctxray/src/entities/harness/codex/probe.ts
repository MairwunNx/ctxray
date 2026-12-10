import type { Exchange, Json, Step } from "#shared/contract/index.ts";
import type { Segment } from "../capture/model.ts";
import { segmentCodex } from "./segment.ts";

// Far more tools than any setup has: Codex returns as many as the limit allows (0.174.0).
const LIMIT = 10_000;

// Codex 0.174.0 finds deferred tools by BM25 over their metadata, the server's name among it. An empty query
// finds nothing, and `my_docs` misses the tools of `my-docs`: the words of each server's name find them all.
export const toolSearchStep = (request: Exchange): Step | undefined => {
  const tools = Array.isArray(request.body["tools"]) ? (request.body["tools"] as Json[]) : [];
  if (!tools.some((tool) => tool["type"] === "tool_search")) return undefined;
  const servers = segmentCodex(request, "").filter(
    (segment) => segment.component === "mcp" && segment.deferred && !segment.id.includes("/"),
  );
  const words = new Set(servers.flatMap((server) => server.id.split(/[^a-zA-Z0-9]+/).filter(Boolean)));
  if (words.size === 0) return undefined;
  return {
    item: { type: "tool_search_call", execution: "client", arguments: { query: [...words].join(" "), limit: LIMIT } },
  };
};

// The schemas the search answered with, each still deferred: the model has them only once it searches.
export const toolSearchFound = (request: Exchange, work: string): Segment[] => {
  const input = Array.isArray(request.body["input"]) ? (request.body["input"] as Json[]) : [];
  const found = input.filter((item) => item["type"] === "tool_search_output");
  return segmentCodex({ ...request, body: { input: found } }, work)
    .filter((segment) => segment.component === "mcp")
    .map((segment) => ({ ...segment, deferred: true }));
};
