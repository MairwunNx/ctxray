import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { AutofixMcp, HarnessId } from "#shared/contract/index.ts";
import { tomlTable } from "../codex/toml.ts";
import { userMcpFile } from "./user-mcp.ts";
import type { UserScope } from "./user-scope.ts";

// Where each harness reads a user's skills, under HOME.
const SKILLS: Record<HarnessId, string> = {
  "claude-code": ".claude/skills",
  codex: ".codex/skills",
  "cursor-cli": ".cursor/skills",
  "gemini-cli": ".gemini/skills",
  opencode: ".config/opencode/skills",
};

// One server in the words of each harness's own config.
const entryOf = (harness: HarnessId, server: AutofixMcp): Record<string, unknown> => {
  if ("url" in server) {
    if (harness === "claude-code") return { type: "http", url: server.url, headers: server.headers };
    if (harness === "codex") return { url: server.url, http_headers: server.headers };
    if (harness === "gemini-cli") return { httpUrl: server.url, headers: server.headers };
    if (harness === "opencode") return { type: "remote", url: server.url, headers: server.headers };
    return { url: server.url, headers: server.headers };
  }
  const args = server.args ?? [];
  if (harness === "opencode") {
    return { type: "local", command: [server.command, ...args], environment: server.env };
  }
  return { command: server.command, args, env: server.env };
};

const KEYS: Record<HarnessId, string> = {
  "claude-code": "mcpServers",
  codex: "mcp_servers",
  "cursor-cli": "mcpServers",
  "gemini-cli": "mcpServers",
  opencode: "mcp",
};

const configText = (harness: HarnessId, servers: Record<string, Record<string, unknown>>) =>
  harness === "codex"
    ? Object.entries(servers)
        .map(([name, entry]) => tomlTable(["mcp_servers", name], entry))
        .join("\n")
    : JSON.stringify({ [KEYS[harness]]: servers }, null, 2);

export type OwnScope = { skills: readonly string[]; mcp: Readonly<Record<string, AutofixMcp>> };

// A HOME of its own for a run, with the skills and MCP servers the config gives the harness, laid out where the
// harness reads a user's. The launch then takes them in as it takes a user's own, behind ctxray.
export const ownScope = async (harness: HarnessId, own: OwnScope, project: string): Promise<UserScope> => {
  const home = await mkdtemp(join(tmpdir(), "ctxray-own-"));
  for (const skill of own.skills) {
    await cp(skill, join(home, SKILLS[harness], basename(skill)), { recursive: true, dereference: true });
  }
  const servers = Object.fromEntries(Object.entries(own.mcp).map(([name, server]) => [name, entryOf(harness, server)]));
  if (Object.keys(servers).length > 0) {
    const file = userMcpFile(harness, { home, env: {} });
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, configText(harness, servers));
  }
  return { home, env: {}, project };
};
