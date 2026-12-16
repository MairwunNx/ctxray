import type { Json } from "./model.ts";

// Where a streamed event carries a piece of one growing string, and which string it grows: a tool call's
// arguments or the text of a block, by the provider's own shape.
type Piece = { key: string; holder: Json; field: string };

const pieceOf = (event: Json): Piece | undefined => {
  const delta = event["delta"] as Json | undefined;
  // Anthropic: `content_block_delta` with `partial_json` or `text`.
  if (event["type"] === "content_block_delta" && delta) {
    const field = typeof delta["partial_json"] === "string" ? "partial_json" : "text";
    return typeof delta[field] === "string" ? { key: `b${event["index"]}`, holder: delta, field } : undefined;
  }
  // Responses: `response.function_call_arguments.delta` and `response.output_text.delta`.
  if (typeof event["type"] === "string" && event["type"].endsWith(".delta") && typeof event["delta"] === "string") {
    return {
      key: `${event["type"]}:${event["item_id"]}:${event["content_index"] ?? ""}`,
      holder: event,
      field: "delta",
    };
  }
  return undefined;
};

// Chat Completions: each choice's content and each tool call's arguments.
const chatPieces = (event: Json): Piece[] =>
  (Array.isArray(event["choices"]) ? (event["choices"] as Json[]) : []).flatMap((choice) => {
    const delta = choice["delta"] as Json | undefined;
    if (!delta) return [];
    const calls = (Array.isArray(delta["tool_calls"]) ? (delta["tool_calls"] as Json[]) : []).flatMap((call) => {
      const fn = call["function"] as Json | undefined;
      return fn && typeof fn["arguments"] === "string"
        ? [{ key: `c${choice["index"]}:t${call["index"]}`, holder: fn, field: "arguments" }]
        : [];
    });
    const text =
      typeof delta["content"] === "string"
        ? [{ key: `c${choice["index"]}:text`, holder: delta, field: "content" }]
        : [];
    return [...text, ...calls];
  });

// A streamed answer with each growing string whole in its first piece and empty in the rest. The harness
// rebuilds the same text, and a path the model streamed in bits, like the project copy's folder, now stands in
// one string where a recording can find it.
export const coalesceStream = (text: string): string => {
  const blocks = text.split("\n\n").map((block) => {
    const lines = block.split("\n");
    const at = lines.findIndex((line) => line.startsWith("data: ") && line !== "data: [DONE]");
    let event: Json | undefined;
    try {
      event = at === -1 ? undefined : (JSON.parse(lines[at]?.slice(6) ?? "") as Json);
    } catch {
      event = undefined;
    }
    return { lines, at, event };
  });
  const first = new Map<string, Piece>();
  for (const { event } of blocks) {
    if (!event) continue;
    const pieces = [...(pieceOf(event) ? [pieceOf(event) as Piece] : []), ...chatPieces(event)];
    for (const piece of pieces) {
      const head = first.get(piece.key);
      if (!head) first.set(piece.key, piece);
      else {
        head.holder[head.field] = String(head.holder[head.field]) + String(piece.holder[piece.field]);
        piece.holder[piece.field] = "";
      }
    }
  }
  return blocks
    .map(({ lines, at, event }) =>
      event
        ? lines.map((line, index) => (index === at ? `data: ${JSON.stringify(event)}` : line)).join("\n")
        : lines.join("\n"),
    )
    .join("\n\n");
};
