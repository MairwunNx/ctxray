import { textOf } from "#shared/markdown/index.ts";
import type { Command, McpDeclaration, Problem } from "../inventory.ts";
import { lintMcpConfig } from "../mcp-file.ts";
import { mcpMergeProblems } from "../mcp-names.ts";
import { type Project, readMatching } from "../project.ts";
import { opencodeMcpProblems } from "./mcp-schema.ts";

const CONFIG = /^(?:(.*)\/)?(?:\.opencode\/)?opencode\.jsonc?$/;

// The parts of an opencode.json that change what OpenCode loads. It merges every config from the git root down
// to the cwd, the deeper one winning (ADR 0008).
export type OpencodeConfig = {
  dir: string;
  path: string;
  instructions: string[]; // globs and paths, matched from the cwd up to the root
  mcp: McpDeclaration[];
  commands: Command[]; // defined in the config itself
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export const readOpencodeConfigs = async (project: Project, problems: Problem[]): Promise<OpencodeConfig[]> =>
  (await readMatching(project, CONFIG)).map(({ path, match, text }) => {
    // OpenCode reads its whole config the way it reads the MCP servers in it.
    const raw = lintMcpConfig("opencode", text, path, problems) ?? {};
    const dir = match[1] ?? "";
    const instructions = (Array.isArray(raw["instructions"]) ? raw["instructions"] : [])
      .map(String)
      .filter((entry) => !/^https?:\/\//.test(entry) && !entry.startsWith("~/") && !entry.startsWith("/"));
    const servers = record(raw["mcp"]);
    const mcp = Object.entries(servers).map(([name, value]) => ({
      name,
      path,
      enabled: record(value)["enabled"] !== false,
    }));
    const file = { path, text, section: "mcp" };
    problems.push(...opencodeMcpProblems(servers, file), ...mcpMergeProblems("opencode", "OpenCode", mcp, file));
    const commands = Object.entries(record(raw["command"])).map(([name, value]) => {
      const command = record(value);
      const body = textOf(command["template"]) ?? "";
      return { name, path, dir, description: textOf(command["description"]) ?? "", body };
    });
    return { dir, path, instructions, mcp, commands };
  });
