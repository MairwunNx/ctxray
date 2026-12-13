// biome-ignore-all lint/suspicious/noTemplateCurlyInString: a harness's variable syntax is what these tests feed in
import { describe, expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import { createMcpVars, namesIn } from "./mcp-vars.ts";

// Every field of an entry counts, in its harness's syntax only (TASK-39): url, headers, env, args, command.
describe("namesIn", () => {
  test.each<[HarnessId, Record<string, unknown>, string[]]>([
    ["claude-code", { url: "${U}/mcp", headers: { Authorization: "Bearer ${T}" } }, ["U", "T"]],
    ["claude-code", { command: "npx", args: ["--key", "${A:-x}"], env: { K: "${E}" } }, ["A", "E"]],
    ["claude-code", { url: "$U/${env:V}/{env:W}" }, ["env:V"]],
    ["cursor-cli", { url: "${env:U}/mcp", headers: { X: "${T}" } }, ["U", "T"]],
    ["cursor-cli", { env: { K: "$E" }, args: ["{env:A}"] }, []],
    ["gemini-cli", { httpUrl: "$U/mcp", headers: { X: "${T:-d}" } }, ["U", "T"]],
    ["gemini-cli", { command: "node", args: ["$A"], env: { K: "${E}" } }, ["A", "E"]],
    ["opencode", { type: "remote", url: "{env:U}/mcp", headers: { X: "Bearer {env:T}" } }, ["U", "T"]],
    ["opencode", { type: "local", command: ["x", "{env:A}"], environment: { K: "{env:E}" } }, ["A", "E"]],
    ["opencode", { url: "${U}/mcp" }, []],
    ["codex", { url: "${U}/mcp", http_headers: { X: "${T}" } }, []],
    ["codex", { url: "http://h", bearer_token_env_var: "T", env_http_headers: { "X-Org": "O" } }, ["T", "O"]],
    ["codex", { command: "x", env_vars: ["A", { name: "B" }], http_headers_helper_env_vars: ["C"] }, ["A", "B", "C"]],
  ])("%s: %j", (harness, entry, names) => {
    expect(namesIn(harness, entry)).toEqual(names);
  });
});

// Only what the routed entries name reaches the run, and ctxray's own environment wins.
describe("createMcpVars", () => {
  const user = { U: "http://u", T: "token-1234", HOME: "/Users/me", OTHER: "secret-other" };

  test.each<[string, Record<string, unknown>[], Record<string, string>]>([
    ["named variables only", [{ url: "${U}/mcp", headers: { X: "${T}" } }], { U: "http://u", T: "token-1234" }],
    ["one the user hasn't set stays unset", [{ url: "${NONE}/mcp" }], {}],
    ["one ctxray sets itself stays ctxray's", [{ args: ["${HOME}/x"] }], {}],
    ["nothing routed, nothing passed", [], {}],
  ])("%s", (_, entries, expected) => {
    const vars = createMcpVars("claude-code", { HOME: "/run/home", PATH: "/bin" }, user);
    for (const entry of entries) vars.refer(entry);
    expect(vars.env()).toEqual(expected);
  });

  test("a url gets the user's value, under the run's own", () => {
    const vars = createMcpVars("claude-code", { HOME: "/run/home" }, user);
    expect(vars.expand("${U}/${HOME}")).toBe("http://u//run/home");
  });
});
