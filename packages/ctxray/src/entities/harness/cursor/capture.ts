import { join } from "node:path";
import { cursorName } from "../capture/mcp-name.ts";
import type { CaptureAdapter } from "../capture/model.ts";
import { cursorCliVersion, launchCursorCli } from "./launch.ts";
import { segmentCursorCli } from "./segment.ts";

// Cursor CLI at experimental capture tier, through its local build (ADR 0009). `Read` and `Write` take an absolute path, a command runs through `Shell`.
export const CURSOR_CLI_CAPTURE: CaptureAdapter = {
  binary: "cursor-agent-local",
  defaultModel: "claude-sonnet-5-5",
  // A DNS prewarm and telemetry to Cursor, and npm: the local build carries on when the guard refuses them.
  probes: ["api2.cursor.sh:443", "registry.npmjs.org:443"],
  version: cursorCliVersion,
  launch: launchCursorCli,
  // No skill tool: the model reads the skill's SKILL.md, the path its listing gives.
  call: ({ tool, input }, work) => {
    if (tool === "Read" || (tool === "Skill" && typeof input["path"] === "string")) {
      return { name: "Read", input: { path: join(work, String(input["path"])) } };
    }
    if (tool === "Shell") return { name: "Shell", input: { command: String(input["command"]) } };
    if (tool === "Write") {
      return { name: "Write", input: { path: join(work, String(input["path"])), contents: String(input["content"]) } };
    }
    return { name: tool, input };
  },
  mcpName: cursorName,
  // The build lists MCP servers in a catalogue and calls their tools through `CallMcpTool`.
  mcpCall: (server, tool, input) => ({ tool: "CallMcpTool", input: { server, toolName: tool, arguments: input } }),
  mcpOf: ({ name, input }) => {
    const { server, toolName } = (input ?? {}) as { server?: unknown; toolName?: unknown };
    return name === "CallMcpTool" && typeof server === "string" && typeof toolName === "string"
      ? { server, tool: toolName }
      : undefined;
  },
  segment: segmentCursorCli,
};
