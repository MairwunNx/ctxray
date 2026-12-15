import type { Exchange, Json, Step } from "#shared/contract/index.ts";
import type { Segment } from "../capture/model.ts";
import { hasCodeMode } from "./code-mode.ts";
import { execFound, execStep } from "./exec-probe.ts";
import { segmentCodex } from "./segment.ts";

// Far more tools than any setup has: Codex returns as many as the limit allows (0.174.0).
const LIMIT = 10_000;

const items = (request: Exchange) => (Array.isArray(request.body["input"]) ? (request.body["input"] as Json[]) : []);

// The MCP servers whose tools wait in `<tools>` until the model asks.
const deferredServers = (request: Exchange) =>
  segmentCodex(request, "").filter(
    (segment) => segment.component === "mcp" && segment.deferred && !segment.id.includes("/"),
  );

// Codex 0.174.0 finds deferred tools by BM25 over their metadata, the server's name among it. An empty query
// finds nothing, and `my_docs` misses the tools of `my-docs`: the words of each server's name find them all.
const toolSearchStep = (request: Exchange): Step | undefined => {
  const tools = Array.isArray(request.body["tools"]) ? (request.body["tools"] as Json[]) : [];
  if (!tools.some((tool) => tool["type"] === "tool_search")) return undefined;
  if (items(request).some((item) => item["type"] === "tool_search_output")) return undefined;
  const words = new Set(deferredServers(request).flatMap((server) => server.id.split(/[^a-zA-Z0-9]+/).filter(Boolean)));
  if (words.size === 0) return undefined;
  return {
    item: { type: "tool_search_call", execution: "client", arguments: { query: [...words].join(" "), limit: LIMIT } },
  };
};

// The next answer that makes Codex send deferred MCP schemas: a tool search on models that have one, `exec` over
// `ALL_TOOLS` on code-mode models. Undefined once the latest request holds them all.
export const probeStep = (request: Exchange): Step | undefined =>
  hasCodeMode(request) ? execStep(request, deferredServers(request).length) : toolSearchStep(request);

// The schemas the probe answered with, each still deferred: the model has them only once it asks.
export const probeFound = (request: Exchange, work: string): Segment[] => {
  if (hasCodeMode(request)) return execFound(request);
  const found = items(request).filter((item) => item["type"] === "tool_search_output");
  return segmentCodex({ ...request, body: { input: found } }, work)
    .filter((segment) => segment.component === "mcp")
    .map((segment) => ({ ...segment, deferred: true }));
};
