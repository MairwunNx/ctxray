import { join } from "node:path";
import { doubleUnderscore } from "../capture/mcp-name.ts";
import type { CaptureAdapter } from "../capture/model.ts";
import { claudeCodeVersion, launchClaudeCode } from "./launch.ts";
import { probeFound, probeStep } from "./probe.ts";
import { segmentClaudeCode } from "./segment.ts";

// Claude Code at capture tier (ADR 0005). `Read` and `Write` take an absolute `file_path`, a skill goes through
// `Skill`, a command through `Bash`.
export const CLAUDE_CODE_CAPTURE: CaptureAdapter = {
  binary: "claude",
  defaultModel: "claude-sonnet-5-5",
  version: claudeCodeVersion,
  launch: launchClaudeCode,
  call: ({ tool, input }, work) => {
    if (tool === "Read") return { name: "Read", input: { file_path: join(work, String(input["path"])) } };
    if (tool === "Skill") return { name: "Skill", input: { skill: String(input["name"]) } };
    if (tool === "Shell") return { name: "Bash", input: { command: String(input["command"]) } };
    if (tool === "Write") {
      return {
        name: "Write",
        input: { file_path: join(work, String(input["path"])), content: String(input["content"]) },
      };
    }
    return { name: tool, input };
  },
  mcpName: doubleUnderscore,
  segment: segmentClaudeCode,
  probe: { step: probeStep, found: probeFound },
};
