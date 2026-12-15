import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import { mcpCommands } from "./mcp-command.ts";
import { runOn } from "./scripts.fixture.ts";

type Server = { command: string; args?: string[]; cwd?: string };
const json = (key: string) => (server: Server) => JSON.stringify({ [key]: { tools: server } }, null, 2);
const toml = (server: Server) =>
  `[mcp_servers.tools]\ncommand = ${JSON.stringify(server.command)}\nargs = ${JSON.stringify(server.args ?? [])}\n${server.cwd ? `cwd = ${JSON.stringify(server.cwd)}\n` : ""}`;
const opencode = (server: Server) =>
  JSON.stringify({
    mcp: { tools: { type: "local", command: [server.command, ...(server.args ?? [])], cwd: server.cwd } },
  });

const SRV = { command: "bun", args: ["srv.ts"] };
const LOCAL = { type: "local", command: ["bun", "srv.ts"] };

const FILES: [HarnessId, string, (server: Server) => string][] = [
  ["claude-code", ".mcp.json", json("mcpServers")],
  ["cursor-cli", ".cursor/mcp.json", json("mcpServers")],
  ["codex", ".codex/config.toml", toml],
  ["gemini-cli", ".gemini/settings.json", json("mcpServers")],
  ["opencode", "opencode.json", opencode],
  ["opencode", ".opencode/opencode.jsonc", opencode],
];

test.each(FILES)("%s: %s starts a server that doesn't exist", async (harness, file, shape) => {
  const found = await runOn(harness, { [file]: shape({ command: "node", args: ["mcp/server.js"] }) }, mcpCommands);
  expect(found.map((line) => line.replace(/:\d+ /, " "))).toEqual([`error lint.mcpMissing ${file} mcp/server.js`]);
});

// Windows has no execute bit, so the check stays quiet there.
test.skipIf(process.platform === "win32").each(FILES)(
  "%s: %s starts a binary without +x",
  async (harness, file, shape) => {
    const files = { [file]: shape({ command: "./bin/mcp" }), "bin/mcp": "#!/bin/sh\n" };
    expect((await runOn(harness, files, mcpCommands)).map((line) => line.split(" ")[1])).toEqual([
      "lint.mcpNotExecutable",
    ]);
  },
);

// Both servers start one missing script: each finding points into its own entry, not at the first mention.
const twoServers: [HarnessId, string, string][] = [
  ["claude-code", ".mcp.json", JSON.stringify({ mcpServers: { good: SRV, bad: SRV } }, null, 2)],
  ["cursor-cli", ".cursor/mcp.json", JSON.stringify({ mcpServers: { good: SRV, bad: SRV } }, null, 2)],
  [
    "codex",
    ".codex/config.toml",
    ["good", "bad"].map((name) => `[mcp_servers.${name}]\ncommand = "bun"\nargs = ["srv.ts"]\n`).join("\n"),
  ],
  ["gemini-cli", ".gemini/settings.json", JSON.stringify({ mcpServers: { good: SRV, bad: SRV } }, null, 2)],
  ["opencode", "opencode.json", JSON.stringify({ mcp: { good: LOCAL, bad: LOCAL } }, null, 2)],
];

test.each(twoServers)("%s: %s points each server at its own line", async (harness, file, text) => {
  const lines = text.split("\n");
  const script = (name: string) => {
    const start = lines.findIndex((line) => line.includes(name));
    return `${file}:${lines.findIndex((line, at) => at > start && line.includes("srv.ts")) + 1}`;
  };
  const found = (await runOn(harness, { [file]: text }, mcpCommands)).map((line) => line.split(" ")[2]);
  expect(found).toEqual([script("good"), script("bad")]);
});

test.each(FILES)("%s: %s finds the server under its cwd", async (harness, file, shape) => {
  const files = { [file]: shape({ command: "./server.sh", cwd: "tools" }), "tools/server.sh+x": "#!/bin/sh\n" };
  expect(await runOn(harness, files, mcpCommands)).toEqual([]);
});

test.each(FILES)("%s: %s leaves PATH commands alone", async (harness, file, shape) => {
  expect(await runOn(harness, { [file]: shape({ command: "npx", args: ["-y", "@acme/mcp"] }) }, mcpCommands)).toEqual(
    [],
  );
});
