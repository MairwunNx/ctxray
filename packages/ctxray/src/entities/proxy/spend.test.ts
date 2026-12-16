import { expect, test } from "bun:test";
import type { Exchange } from "./model.ts";
import { createSpend } from "./spend.ts";

const exchange = (path: string, body: Record<string, unknown>): Exchange => ({
  seq: 0,
  session: "s",
  protocol: "chat",
  path,
  retries: 0,
  headers: {},
  body,
});
const answer = (text: string) => ({ status: 200, contentType: "application/json", text });

// Cursor CLI asks GET /v1/models: no model, no tokens, nothing to price.
test("a call that used no tokens names no unpriced model", () => {
  const spend = createSpend({}, { "cheap-model": { input: 1, output: 1 } });
  spend.add(exchange("/v1/models", {}), answer('{"data":[]}'));
  spend.add(exchange("/v1/chat/completions", { model: "cheap-model" }), answer('{"usage":{"prompt_tokens":10}}'));
  expect(spend.total().unpriced).toEqual([]);
  spend.add(exchange("/v1/chat/completions", { model: "nobody-priced" }), answer('{"usage":{"prompt_tokens":5}}'));
  expect(spend.total().unpriced).toEqual(["nobody-priced"]);
});
