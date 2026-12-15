import { type Problem, problem } from "../inventory.ts";
import { brokenField, type Check, object, oneOf, text, textMap, texts } from "../mcp-config.ts";
import { lineOf, type McpFile } from "../mcp-names.ts";

const flag: Check = [(value) => typeof value === "boolean", "boolean"];
const positive: Check = [(value) => Number.isInteger(value) && (value as number) > 0, "int > 0"];

// The schema OpenCode 1.19.6 reads an `mcp` entry with (McpLocalConfig, McpRemoteConfig, McpOAuthConfig in its
// build). Keys it doesn't know it drops, `command` may be an empty list.
const LOCAL: Record<string, Check> = {
  command: [texts, "string[]"],
  cwd: [text, "string"],
  environment: [textMap, "Record<string, string>"],
  enabled: flag,
  timeout: positive,
};
const REMOTE: Record<string, Check> = {
  url: [text, "string"],
  enabled: flag,
  headers: [textMap, "Record<string, string>"],
  timeout: positive,
};
const OAUTH: Record<string, Check> = {
  clientId: [text, "string"],
  clientSecret: [text, "string"],
  scope: [text, "string"],
  callbackPort: [(value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535, "1–65535"],
  redirectUri: [text, "string"],
};
const TYPE = oneOf("local", "remote");
const TRANSPORT = ["type", "command", "url"];

type Broken = { field: string; expected: string };

const oauthBroken = (oauth: unknown): Broken | undefined => {
  if (oauth === undefined || oauth === false) return undefined;
  if (!object(oauth)) return { field: "oauth", expected: "false | object" };
  const broken = brokenField(oauth as Record<string, unknown>, OAUTH, "");
  return broken && { field: `oauth.${broken.field}`, expected: broken.expected };
};

const opencodeBroken = (server: Record<string, unknown>): Broken | undefined => {
  const { type } = server;
  if (type === "local") return brokenField(server, LOCAL, "command");
  if (type === "remote") return brokenField(server, REMOTE, "url") ?? oauthBroken(server["oauth"]);
  return { field: "type", expected: TYPE[1] };
};

// `mcp-transport` and `mcp-config`: OpenCode checks its whole config against its schema and refuses to start, with
// exit code 1, over one `mcp` entry that breaks it (1.19.6). An entry with a boolean `enabled` passes as a bare
// switch for a server defined elsewhere instead: OpenCode keeps only `enabled`, and its command or url is gone.
export const opencodeMcpProblems = (servers: Record<string, unknown>, file: McpFile): Problem[] =>
  Object.entries(servers).flatMap(([name, value]) => {
    const line = lineOf(file, name);
    if (!object(value)) return [problem("lint.mcpEntryOpencode", "error", file.path, { name }, line)];
    const server = value as Record<string, unknown>;
    const broken = opencodeBroken(server);
    if (broken === undefined) return [];
    if (typeof server["enabled"] === "boolean") {
      if (server["command"] === undefined && server["url"] === undefined) return [];
      return [problem("lint.mcpDroppedOpencode", "error", file.path, { name, ...broken }, line)];
    }
    const key = TRANSPORT.includes(broken.field) ? "lint.mcpTransportOpencode" : "lint.mcpConfigOpencode";
    return [problem(key, "error", file.path, { name, ...broken }, line)];
  });
