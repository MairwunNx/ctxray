import { join } from "node:path";
import { opencodeName } from "../capture/mcp-name.ts";
import type { CaptureAdapter } from "../capture/model.ts";
import { launchOpencode, opencodeVersion } from "./launch.ts";
import { segmentOpencode } from "./segment.ts";

// OpenCode at capture tier (ADR 0008). Reading a file is `read`, writing one `write`, a skill loads through
// `skill`, a command runs through `bash`.
export const OPENCODE_CAPTURE: CaptureAdapter = {
  binary: "opencode",
  defaultModel: "claude-sonnet-5-5",
  version: opencodeVersion,
  launch: launchOpencode,
  call: ({ tool, input }, work) => {
    if (tool === "Read") return { name: "read", input: { filePath: join(work, String(input["path"])) } };
    if (tool === "Skill") return { name: "skill", input: { name: String(input["name"]) } };
    if (tool === "Shell") {
      const command = String(input["command"]);
      return { name: "bash", input: { command, description: command } };
    }
    if (tool === "Write") {
      return {
        name: "write",
        input: { filePath: join(work, String(input["path"])), content: String(input["content"]) },
      };
    }
    return { name: tool, input };
  },
  mcpName: opencodeName,
  segment: segmentOpencode,
};
