import type { HarnessId } from "#shared/contract/index.ts";
import { createTranslator, DEFAULT_LANG, type MessageKey, type Params } from "#shared/i18n/index.ts";
import { type Problem, problem } from "./inventory.ts";

const english = createTranslator(DEFAULT_LANG);

// An MCP config the harness won't load. Lint reports it, a run stops on it: without the file's servers it would test something
// the user never gets, or start a harness that stops on the file anyway.
export class McpConfigFailure extends Error {
  readonly key: MessageKey;
  readonly params: Params;

  constructor(key: MessageKey, params: Params) {
    super(english(key, params));
    this.name = "McpConfigFailure";
    this.key = key;
    this.params = params;
  }
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

// Strings stay as they are, comments go: what strip-json-comments does before Gemini CLI's JSON.parse.
const withoutComments = (text: string) =>
  text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string?: string) => string ?? " ");

const blank = (text: string) => text.trim() === "";

// A file each harness takes as one with no servers (TASK-40): Claude Code and Cursor CLI any blank file,
// OpenCode only an empty one, it stops on whitespace. Codex reads a blank file as empty TOML, Gemini CLI stops.
const NOTHING: Record<HarnessId, (text: string) => boolean> = {
  "claude-code": blank,
  "cursor-cli": blank,
  opencode: (text) => text === "",
  codex: () => false,
  "gemini-cli": () => false,
};

// Each harness's own reading: Claude Code plain JSON, Gemini CLI JSON with comments but no trailing comma,
// Cursor CLI and OpenCode JSONC, Codex TOML, where a trailing comma in an inline table passes too.
const parse = (harness: HarnessId, text: string): unknown => {
  if (harness === "codex") return Bun.TOML.parse(text);
  if (harness === "gemini-cli") return JSON.parse(withoutComments(text));
  if (harness === "claude-code") return JSON.parse(text);
  return Bun.JSONC.parse(text);
};

const jsonc = (text: string) => {
  try {
    Bun.JSONC.parse(text);
    return true;
  } catch {
    return false;
  }
};

// Why the harness won't load a text it can't parse. Cursor CLI recovers what it can of broken JSON, and ctxray
// can't tell what that is.
// Every reason a harness won't load its MCP config: L1 reports each one under bad-json.
export const MCP_FILE_KEYS: readonly MessageKey[] = [
  "capture.mcpEmpty",
  "capture.mcpComments",
  "capture.mcpComma",
  "capture.mcpSyntax",
  "capture.mcpPartial",
  "capture.geminiEmpty",
  "capture.geminiComma",
  "capture.geminiSyntax",
];

// Gemini CLI doesn't skip such a file: it exits with code 52 and asks you to fix it.
const GEMINI: Partial<Record<MessageKey, MessageKey>> = {
  "capture.mcpEmpty": "capture.geminiEmpty",
  "capture.mcpComma": "capture.geminiComma",
  "capture.mcpSyntax": "capture.geminiSyntax",
};

const reasonOf = (harness: HarnessId, text: string, message: string): [MessageKey, Params] => {
  if (blank(text)) return ["capture.mcpEmpty", {}];
  if (harness === "cursor-cli") return ["capture.mcpPartial", { message }];
  if ((harness === "claude-code" || harness === "gemini-cli") && jsonc(text)) {
    const comments = harness === "claude-code" && withoutComments(text) !== text;
    return [comments ? "capture.mcpComments" : "capture.mcpComma", {}];
  }
  return ["capture.mcpSyntax", { message }];
};

const problemOf = (harness: HarnessId, text: string, message: string): [MessageKey, Params] => {
  const [key, params] = reasonOf(harness, text, message);
  return [(harness === "gemini-cli" && GEMINI[key]) || key, params];
};

// The MCP config in `text` as the harness reads it, {} for a file it takes as empty. `file` names it to the user.
export const parseMcpConfig = (harness: HarnessId, text: string, file: string): Record<string, unknown> => {
  if (NOTHING[harness](text)) return {};
  try {
    return record(parse(harness, text));
  } catch (error) {
    const [key, params] = problemOf(harness, text, error instanceof Error ? error.message : String(error));
    throw new McpConfigFailure(key, { harness, file, ...params });
  }
};

// The same for a file on disk, undefined when there's none.
export const readMcpConfig = async (harness: HarnessId, path: string, file: string) => {
  const found = Bun.file(path);
  return (await found.exists()) ? parseMcpConfig(harness, await found.text(), file) : undefined;
};

// The static reading: the finding in place of the failure, undefined for a file the harness won't load.
export const lintMcpConfig = (harness: HarnessId, text: string, path: string, problems: Problem[]) => {
  try {
    return parseMcpConfig(harness, text, path);
  } catch (error) {
    if (!(error instanceof McpConfigFailure)) throw error;
    problems.push(problem(error.key, "error", path, error.params));
    return undefined;
  }
};
