import { expect, test } from "bun:test";
import { mcpNameProblems } from "./mcp-names.ts";

const PATH = ".codex/config.toml";
const toml = (names: readonly string[]) =>
  names.map((name) => `[mcp_servers.${JSON.stringify(name)}]\ncommand = "bun"\n`).join("\n");
const check = (names: readonly string[], disabled: readonly string[] = []) =>
  mcpNameProblems(
    names.map((name) => ({ name, enabled: !disabled.includes(name) })),
    PATH,
    toml(names),
  ).map(({ severity, key, line, params }) => [severity, key, line, params["name"], params["wire"]]);

// Codex 0.174.0 starts these, and `my.docs` alone reaches the model as `mcp__my_docs`.
test.each(["jira", "my-docs", "my_docs", "my.docs", "a:b", "me@host", "org/docs", "MyDocs", "9docs", "-docs"])(
  "%s is a name Codex starts",
  (name) => {
    expect(check([name])).toEqual([]);
  },
);

test.each(["my docs", "my+docs", "dök", "", "docs!"])("%p is a name Codex won't start", (name) => {
  expect(check(["jira", name])).toEqual([["error", "lint.mcpNameInvalid", 4, name, undefined]]);
});

// The hashes Codex 0.174.0 sent for this pair.
test("two names that meet at the model get a hash each", () => {
  expect(check(["my-docs", "jira", "my_docs"])).toEqual([
    ["warning", "lint.mcpNameClash", 1, "my-docs", "mcp__my_docs_21d62fbaf217"],
    ["warning", "lint.mcpNameClash", 7, "my_docs", "mcp__my_docs_faf1d11efcb5"],
  ]);
});

// Codex starts neither a server switched off nor one under a bad name, so the model sees neither.
test.each<[string, string[], string[], string[]]>([
  ["a server switched off", ["my docs"], ["my docs"], []],
  ["a clash with a server switched off", ["my-docs", "my_docs"], ["my_docs"], []],
  ["a clash with a name Codex won't start", ["my-docs", "my docs"], [], ["lint.mcpNameInvalid"]],
])("%s is no clash", (_, names, disabled, keys) => {
  expect(check(names, disabled).map(([, key]) => key)).toEqual(keys);
});

test("a bare key and a single-quoted one find their line", () => {
  const text = '[mcp_servers.jira]\ncommand = "x"\n\n[mcp_servers.\'my docs\']\ncommand = "x"\n';
  const found = mcpNameProblems([{ name: "my docs", enabled: true }], PATH, text);
  expect(found.map((one) => one.line)).toEqual([4]);
});
