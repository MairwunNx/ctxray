import type { Exchange, Step, ToolCall } from "#shared/contract/index.ts";
import type { ServerRecord } from "#shared/mcp-shim/index.ts";
import type { Inventory } from "../inventory.ts";
import type { RunDirs } from "./isolate.ts";
import type { UserScope } from "./user-scope.ts";

export type Shell = { env: Readonly<Record<string, string | undefined>>; project: string };

// Everything a capture adapter needs to start its harness against ctxray.
export type LaunchContext = {
  dirs: RunDirs;
  cwd: string; // relative to the project root
  prompt: string;
  model: string;
  provider: string | undefined; // the provider a harness with several talks to, as the config names it
  baseUrl: string; // the proxy session
  env: Record<string, string>; // isolation: PATH, HOME, TMPDIR, the egress guard
  // The command line that runs an MCP server behind ctxray's shim, which logs it as `name`.
  shim: (name: string, command: readonly unknown[]) => Promise<unknown[]>;
  // The URL that reaches an HTTP MCP server through ctxray, which logs it as `name`.
  remote: (name: string, url: string) => string;
  user: UserScope | undefined; // set with `userScope: "inherit"`: the user's own rules and skills join the run
  // The user's own environment and project, where the variables an MCP entry names come from (TASK-43). Unset,
  // the run gets none of them.
  shell?: Shell | undefined;
  // `ctxray fix --ai`: instructions on top of the harness's own system prompt, where it takes them, and the
  // project's own MCP servers and hooks left out of the run.
  system?: string | undefined;
  ownConfigOnly?: boolean | undefined;
};

// The prompt of a harness without a place for extra system instructions: they go first.
export const promptWithSystem = ({ system, prompt }: Pick<LaunchContext, "system" | "prompt">) =>
  system === undefined || system === "" ? prompt : `${system}\n\n${prompt}`;

// `sandboxesItself`: this run's own answer, over the adapter's.
// `forwarded`: the user's variables the MCP entries name, under the launch's own environment.
export type Launch = {
  command: string[];
  env: Record<string, string>;
  stdin?: string;
  sandboxesItself?: boolean;
  forwarded?: Record<string, string>;
};

// The model's side of a turn, as a test names it: `Read` a file (`path`), load a `Skill` (`name`, and the
// `path` of its SKILL.md for a harness that reads it), run a `Shell` command, `Write` a file (`path`, `content`),
// or any tool by the harness's own name.
export type Intent = { tool: string; input: Record<string, unknown> };

// One chunk of a request ctxray could tie to a source: a file by its path, or a piece of the harness.
export type Segment = {
  component: "system" | "rules" | "skills" | "mcp" | "commands" | "tools" | "messages";
  id: string; // `system:<title>`, a rule's path, a skill's name, `<server>/<tool>`, a tool's name
  text: string;
  evidence?: "marker" | "fingerprint" | "canary";
  deferred?: boolean; // an MCP tool listed by name only, its schema held back until the model asks
  source?: string; // the file the harness itself names for it, like a skill's SKILL.md
  wire?: string; // the name the model calls an MCP tool by, when the id only guesses its server
};

export type CaptureAdapter = {
  binary: string; // the executable on PATH
  defaultModel: string; // pinned: the model changes the payload (ADR 0013)
  sandboxesItself?: boolean; // runs the agent's commands in a sandbox of its own
  runtime?: string; // an interpreter it needs on PATH, like Node for Gemini CLI's script
  // `host:port` it reaches for on its own and runs fine without. The egress guard still refuses them, the run
  // only stops counting them as a leak.
  probes?: readonly string[];
  version: (binary: string, env: Record<string, string>) => Promise<string>;
  launch: (binary: string, context: LaunchContext, inventory: Inventory) => Promise<Launch>;
  call: (intent: Intent, work: string, request: Exchange) => ToolCall;
  // The name the model calls an MCP server's tool by, as the harness lists it.
  mcpName: (server: string, tool: string) => string;
  // A harness that reaches MCP tools through a tool of its own, like Cursor CLI's `CallMcpTool`: how the model
  // calls one, and which server and tool a call of the model's reached.
  mcpCall?: (server: string, tool: string, input: Record<string, unknown>) => Intent;
  mcpOf?: (call: { name: string; input: unknown }) => { server: string; tool: string } | undefined;
  segment: (request: Exchange, work: string) => Segment[];
  // A harness that holds MCP schemas back until the model asks, like Codex behind `tool_search` or `exec`: the
  // next answer that makes it send more of them, undefined once the latest request holds all it needs, and the
  // schemas that request carries. `servers`: what each MCP server told the harness so far.
  probe?: {
    step: (request: Exchange, servers: Readonly<Record<string, ServerRecord>>) => Step | undefined;
    found: (request: Exchange, work: string) => Segment[];
  };
};
