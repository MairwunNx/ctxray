import { join } from "node:path";
import { geminiName } from "../capture/mcp-name.ts";
import type { CaptureAdapter } from "../capture/model.ts";
import { geminiCliVersion, launchGeminiCli } from "./launch.ts";
import { segmentGeminiCli } from "./segment.ts";

// Gemini CLI at capture tier (ADR 0007). Reading a file is `read_file`, writing one `write_file`, a skill loads
// through `activate_skill`, a command runs through `run_shell_command`.
export const GEMINI_CLI_CAPTURE: CaptureAdapter = {
  binary: "gemini",
  defaultModel: "gemini-2.5-flash",
  runtime: "node",
  version: geminiCliVersion,
  launch: launchGeminiCli,
  call: ({ tool, input }, work) => {
    if (tool === "Read") return { name: "read_file", input: { file_path: join(work, String(input["path"])) } };
    if (tool === "Skill") return { name: "activate_skill", input: { name: String(input["name"]) } };
    if (tool === "Shell") return { name: "run_shell_command", input: { command: String(input["command"]) } };
    if (tool === "Write") {
      return {
        name: "write_file",
        input: { file_path: join(work, String(input["path"])), content: String(input["content"]) },
      };
    }
    return { name: tool, input };
  },
  mcpName: geminiName,
  segment: segmentGeminiCli,
};
