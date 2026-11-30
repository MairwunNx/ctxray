import { afterAll, expect, test } from "bun:test";
import { resolveAutofix } from "#entities/user-config/index.ts";
import { expandHeaders, realBackend } from "./backend.ts";
import { AiFailure } from "./failure.ts";

const EGRESS = { proxy: undefined, noProxy: [], ca: [] };

test.each<[string, Record<string, string>, Record<string, string>, Record<string, string>]>([
  ["a plain value", { "X-Team": "payments" }, {}, { "X-Team": "payments" }],
  ["a variable", { "X-Tenant": `\${TENANT}` }, { TENANT: "rwb" }, { "X-Tenant": "rwb" }],
  [
    "a variable in text",
    { Authorization: `Bearer \${GW_TOKEN}` },
    { GW_TOKEN: "t0k" },
    { Authorization: "Bearer t0k" },
  ],
])("headers: %s", (_, headers, env, expected) => {
  expect(expandHeaders(headers, env)).toEqual(expected);
});

test("a header's variable that isn't set stops the run by its name", () => {
  const run = () => expandHeaders({ "X-Tenant": `\${TENANT}` }, {});
  expect(run).toThrow(AiFailure);
  try {
    run();
  } catch (error) {
    expect((error as AiFailure).params).toEqual({ name: "TENANT" });
  }
});

test("apiKeyEnv naming an empty variable stops the run, and names only the variable", () => {
  const settings = resolveAutofix({ apiKeyEnv: "CORP_LLM_TOKEN" }, undefined);
  expect(() => realBackend(settings, {}, EGRESS, {}).check()).toThrow(AiFailure);
  expect(() => realBackend(settings, { CORP_LLM_TOKEN: "secret" }, EGRESS, {}).check()).not.toThrow();
});

// A gateway of the company: it needs its own key and a header, and answers with usage.
const seen: Headers[] = [];
const gateway = Bun.serve({
  port: 0,
  fetch: (request) => {
    seen.push(request.headers);
    return Response.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-5",
      content: [{ type: "text", text: "done" }],
      stop_reason: "end_turn",
      usage: { input_tokens: 1200, output_tokens: 300 },
    });
  },
});
afterAll(() => gateway.stop(true));

test("a real run reaches the gateway with the key of apiKeyEnv and the headers, never the harness's dummy key", async () => {
  const settings = resolveAutofix(
    {
      upstream: `http://127.0.0.1:${gateway.port}`,
      apiKeyEnv: "CORP_LLM_TOKEN",
      headers: { "X-Team": `\${TEAM}` },
      budget: { tokens: 1000 },
    },
    undefined,
  );
  const backend = realBackend(settings, { CORP_LLM_TOKEN: "corp-key", TEAM: "payments" }, EGRESS, {});
  backend.check();
  const turns = backend.open();
  const turn = () =>
    turns.handler({
      session: "s",
      protocol: "anthropic",
      route: "turn",
      stream: false,
      path: "/v1/messages",
      search: "",
      method: "POST",
      headers: new Headers({ "x-api-key": "ctxray-dummy-key" }),
      body: { model: "claude-sonnet-5-5", messages: [{ role: "user", content: "fix" }], tools: [{ name: "Read" }] },
      model: "claude-sonnet-5-5",
    });
  expect((await turn()).status).toBe(200);
  await Bun.sleep(20);
  expect(seen[0]?.get("x-api-key")).toBe("corp-key");
  expect(seen[0]?.get("x-team")).toBe("payments");
  expect(backend.meter.tokens()).toBe(1500);
  // The budget is spent: the next request never leaves ctxray.
  expect(backend.meter.refuse()).toBeDefined();
  expect((await turn()).status).toBe(429);
  expect(seen).toHaveLength(1);
});
