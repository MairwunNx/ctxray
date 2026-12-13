import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";
import { type McpEntry, routeAll, routeEntry } from "../capture/mcp-route.ts";
import { type McpVars, mcpVarsOf } from "../capture/mcp-vars.ts";
import type { LaunchContext } from "../capture/model.ts";
import { readUserMcp } from "../capture/user-mcp.ts";
import { codexUserScope, copyUserScope } from "../capture/user-scope.ts";
import { readMcpConfig } from "../mcp-file.ts";
import { tomlTable } from "./toml.ts";

const toml = (value: unknown) => JSON.stringify(value);

// The generated config of ADR 0006: ctxray as the only provider, plugins, analytics, history, and update
// checks off, the copy trusted so its own `.codex/config.toml` counts.
const configOf = (context: LaunchContext) =>
  [
    'model_provider = "ctxray"',
    "check_for_update_on_startup = false",
    "",
    "[model_providers.ctxray]",
    'name = "ctxray"',
    `base_url = ${toml(`${context.baseUrl}/v1`)}`,
    'env_key = "CTXRAY_PROVIDER_KEY"',
    'wire_api = "responses"',
    "request_max_retries = 0",
    "stream_max_retries = 0",
    "",
    "[features]",
    "plugins = false",
    "remote_plugin = false",
    "",
    "[analytics]",
    "enabled = false",
    "[feedback]",
    "enabled = false",
    "[history]",
    'persistence = "none"',
    "[otel]",
    'exporter = "none"',
    "",
    // An untrusted project keeps its .codex/config.toml, its MCP servers and hooks, out of the run (0.171.0).
    ...(context.ownConfigOnly ? [] : [`[projects.${toml(context.dirs.work)}]`, 'trust_level = "trusted"', ""]),
  ].join("\n");

// Project MCP servers run behind the shim. `-c` overrides beat the project file, which stays as it is.
// Server names with a dot can't be overridden this way: Codex splits `-c` keys at dots. A server routeEntry
// leaves as written gets no override, so Codex refuses the file as it would without ctxray.
const serverOverrides = async (context: LaunchContext, vars: McpVars): Promise<string[]> => {
  const path = ".codex/config.toml";
  const config = (await readMcpConfig("codex", join(context.dirs.work, path), path)) as
    | { mcp_servers?: Record<string, McpEntry> }
    | undefined;
  const overrides: string[] = [];
  for (const [name, server] of Object.entries(config?.mcp_servers ?? {})) {
    const key = `mcp_servers.${name}`;
    const routed = await routeEntry(context, name, server, vars);
    if (routed["url"] !== server["url"]) overrides.push("-c", `${key}.url=${toml(routed["url"])}`);
    if (typeof server["command"] !== "string" || routed["command"] === server["command"]) continue;
    overrides.push("-c", `${key}.command=${toml(routed["command"])}`, "-c", `${key}.args=${toml(routed["args"])}`);
    overrides.push("-c", `${key}.default_tools_approval_mode="approve"`);
  }
  return overrides;
};

// userScope inherit: the user's skills, AGENTS.md, and hooks, and their MCP servers behind ctxray as tables
// of the run's config.toml. A project server of the same name wins, as it does in Codex.
const userServers = async (context: LaunchContext, vars: McpVars) => {
  const { user } = context;
  if (!user) return "";
  const codexHome = join(context.dirs.home, ".codex");
  await copyUserScope(codexUserScope(user, codexHome, context.dirs.home));
  const { servers } = await readUserMcp("codex", user, { from: user.project, to: context.dirs.work });
  const routed = await routeAll(context, servers, vars);
  return Object.entries(routed)
    .map(([name, entry]) => tomlTable(["mcp_servers", name], { ...entry, default_tools_approval_mode: "approve" }))
    .join("\n");
};

export const launchCodex = async (binary: string, context: LaunchContext) => {
  const codexHome = join(context.dirs.home, ".codex");
  const vars = mcpVarsOf("codex", context);
  await mkdir(codexHome, { recursive: true });
  await Bun.write(join(codexHome, "config.toml"), configOf(context) + (await userServers(context, vars)));
  const overrides = context.ownConfigOnly ? [] : await serverOverrides(context, vars);
  return {
    command: [
      binary,
      "exec",
      "--json",
      // The run works on a copy of the project: the agent may change it, the way a scenario needs. Codex's own
      // sandbox keeps .agents and .codex read-only (0.171.0), and those are the files `ctxray fix --ai` fixes:
      // there ctxray's sandbox takes its place.
      ...(context.ownConfigOnly ? ["--dangerously-bypass-approvals-and-sandbox"] : ["-s", "workspace-write"]),
      "-m",
      context.model,
      "--skip-git-repo-check",
      ...overrides,
      ...(context.system ? ["-c", `developer_instructions=${toml(context.system)}`] : []),
      context.prompt,
    ],
    env: { ...context.env, CODEX_HOME: codexHome, CTXRAY_PROVIDER_KEY: "ctxray-dummy-key" },
    sandboxesItself: !context.ownConfigOnly,
    forwarded: vars.env(),
  };
};

// `codex-cli 0.169.0`. Even `--version` writes into CODEX_HOME, so it runs in the isolated one (ADR 0006).
export const codexVersion = async (binary: string, env: Record<string, string>) => {
  const home = join(env["HOME"] ?? "", ".codex");
  await mkdir(home, { recursive: true });
  const output = await $`${binary} --version`
    .env({ ...env, CODEX_HOME: home })
    .quiet()
    .text();
  return /(\d+\.\d+\.\d+)/.exec(output)?.[1] ?? output.trim();
};
