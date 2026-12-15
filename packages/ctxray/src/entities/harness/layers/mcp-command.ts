import type { HarnessId } from "#shared/contract/index.ts";
import { lineOf as tomlLineOf } from "../codex/mcp-names.ts";
import type { Fixer } from "../fix/model.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { lineOf } from "../mcp-names.ts";
import type { Project } from "../project.ts";
import { checkStarted, ownerOf, parseConfig, type Started, wordsOf } from "./script-files.ts";

// Where each harness declares project MCP servers. Every one spawns a stdio server without a shell, in the
// folder it starts in or the server's `cwd` (their builds, 2026-11-28).
const MCP_FILES: Record<HarnessId, { pattern: RegExp; key: string }> = {
  "claude-code": { pattern: /^\.mcp\.json$/, key: "mcpServers" },
  "cursor-cli": { pattern: /(?:^|\/)\.cursor\/mcp\.json$/, key: "mcpServers" },
  codex: { pattern: /(?:^|\/)\.codex\/config\.toml$/, key: "mcp_servers" },
  "gemini-cli": { pattern: /(?:^|\/)\.gemini\/settings\.json$/, key: "mcpServers" },
  opencode: { pattern: /(?:^|\/)(?:\.opencode\/)?opencode\.jsonc?$/, key: "mcp" },
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const baseOf = (owner: string, cwd: unknown) => {
  if (typeof cwd !== "string" || cwd === "" || cwd === ".") return owner;
  if (cwd.startsWith("/") || cwd.includes("$") || cwd.startsWith("~")) return undefined;
  return [owner, cwd.replace(/^\.\//, "")].filter((part) => part !== "").join("/");
};

// The line a server's entry starts on: its key in JSON, its `[mcp_servers.<name>]` table in TOML.
const entryLine = (path: string, text: string, section: string, name: string) =>
  path.endsWith(".toml") ? tomlLineOf(text.split("\n"), name) : lineOf({ path, text, section }, name);

// `mcp-command`: a local MCP server whose script in the project is missing or not executable.
export const mcpCommands = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const { pattern, key } = MCP_FILES[inventory.harness];
  const files = project.files.filter((path) => pattern.test(path));
  const texts = await project.readAll(files);
  const started: Started[] = files.flatMap((file, index) =>
    Object.entries(record(parseConfig(file, texts[index] ?? "")[key])).flatMap(([name, value]) => {
      const entry = record(value);
      const words = wordsOf(entry);
      const base = baseOf(ownerOf(file), entry["cwd"]);
      const from = entryLine(file, texts[index] ?? "", key, name);
      return words && base !== undefined ? [{ file, words, base, label: name, ...(from ? { from } : {}) }] : [];
    }),
  );
  return (await checkStarted(project, started)).map(({ file, line, script, state, label }) =>
    problem(
      state === "missing" ? "lint.mcpMissing" : "lint.mcpNotExecutable",
      state === "missing" ? "error" : "warning",
      file,
      { name: label ?? "", script },
      line,
    ),
  );
};

// `mcp-command`: the execute bit on the script, the one thing a fix can't get wrong. A missing script needs you: only you know where it went.
export const fixMcpCommand: Fixer = {
  fix: ({ key, params }) =>
    key === "lint.mcpNotExecutable"
      ? { edits: [{ kind: "chmod", path: String(params["script"]) }] }
      : { skip: "fix.missingScript" },
};
