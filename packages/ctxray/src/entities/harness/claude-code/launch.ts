import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";
import { type McpEntry, routeAll } from "../capture/mcp-route.ts";
import { type McpVars, mcpVarsOf } from "../capture/mcp-vars.ts";
import type { LaunchContext } from "../capture/model.ts";
import { readUserMcp } from "../capture/user-mcp.ts";
import { claudeUserScope, copyUserScope } from "../capture/user-scope.ts";
import { readMcpConfig } from "../mcp-file.ts";

// Project MCP servers run behind the shim, remote ones behind the proxy. The file belongs to the isolated
// copy, never to the user. Claude Code reads plain JSON and drops a file with comments without a word (2.1.337).
const wrapServers = async (context: LaunchContext, vars: McpVars) => {
  const path = join(context.dirs.work, ".mcp.json");
  const config = (await readMcpConfig("claude-code", path, ".mcp.json")) as
    | { mcpServers?: Record<string, McpEntry> }
    | undefined;
  if (config?.mcpServers === undefined) return;
  config.mcpServers = await routeAll(context, config.mcpServers, vars);
  await Bun.write(path, JSON.stringify(config, null, 2));
};

// userScope inherit: the user's MCP servers, for every project and for this one, go into the run's
// .claude.json behind ctxray, and the hooks of their settings into the run's settings.json. Nothing else of
// the settings comes along: it could point the harness past ctxray.
const inheritUser = async (context: LaunchContext, configDir: string, vars: McpVars) => {
  const { user } = context;
  if (!user) return [];
  await copyUserScope(claudeUserScope(user, configDir));
  const work = await realpath(context.dirs.work);
  const mcp = await readUserMcp("claude-code", user, { from: user.project, to: work });
  const projects: Record<string, { mcpServers: Record<string, McpEntry> }> = {};
  for (const [path, servers] of Object.entries(mcp.projects))
    projects[path] = { mcpServers: await routeAll(context, servers, vars) };
  const servers = await routeAll(context, mcp.servers, vars);
  await Bun.write(join(configDir, ".claude.json"), JSON.stringify({ mcpServers: servers, projects }, null, 2));
  const settings = Bun.file(join(user.env["CLAUDE_CONFIG_DIR"] || join(user.home, ".claude"), "settings.json"));
  const hooks = (await settings.exists())
    ? ((await settings.json().catch(() => ({}))) as { hooks?: unknown }).hooks
    : undefined;
  if (hooks !== undefined) await Bun.write(join(configDir, "settings.json"), JSON.stringify({ hooks }, null, 2));
  return context.ownConfigOnly ? await ownServers(configDir, servers) : [];
};

// Only the run's own servers, and only the user's settings, which are the run's: the project's .mcp.json and
// its hooks stay out (checked on 2.1.311).
const ownServers = async (configDir: string, servers: Record<string, unknown>) => {
  const file = join(configDir, "ctxray-mcp.json");
  await Bun.write(file, JSON.stringify({ mcpServers: servers }, null, 2));
  return ["--mcp-config", file];
};
const OWN_ONLY = ["--strict-mcp-config", "--setting-sources", "user"];

// Claude Code refuses to skip permissions as root, the user of most CI containers. IS_SANDBOX is its own switch
// for a container, where root is the norm.
export const sandboxOf = (uid: number | undefined) => (uid === 0 ? { IS_SANDBOX: "1" } : {});

// The isolation recipe of ADR 0005: a config dir of its own, the proxy as base URL, a dummy key, and every
// switch that stops Claude Code from phoning home.
export const launchClaudeCode = async (binary: string, context: LaunchContext) => {
  const vars = mcpVarsOf("claude-code", context);
  if (!context.ownConfigOnly) await wrapServers(context, vars);
  const configDir = join(context.dirs.home, ".claude-config");
  const servers = await inheritUser(context, configDir, vars);
  return {
    command: [
      binary,
      "-p",
      context.prompt,
      "--output-format",
      "stream-json",
      "--verbose",
      "--model",
      context.model,
      "--permission-mode",
      "bypassPermissions",
      ...(context.ownConfigOnly ? [...OWN_ONLY, ...servers] : []),
      ...(context.system ? ["--append-system-prompt", context.system] : []),
    ],
    env: {
      ...context.env,
      CLAUDE_CONFIG_DIR: configDir,
      ANTHROPIC_BASE_URL: context.baseUrl,
      ANTHROPIC_API_KEY: "ctxray-dummy-key",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_TELEMETRY: "1",
      DISABLE_ERROR_REPORTING: "1",
      DISABLE_AUTOUPDATER: "1",
      CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: "1",
      ...sandboxOf(process.getuid?.()),
    },
    forwarded: vars.env(),
  };
};

// `2.1.311 (Claude Code)`, read with the isolated environment, so even a version probe stays out of ~/.claude.
export const claudeCodeVersion = async (binary: string, env: Record<string, string>) => {
  const output = await $`${binary} --version`.env(env).quiet().text();
  return /^(\d+\.\d+\.\d+)/.exec(output.trim())?.[1] ?? output.trim();
};
