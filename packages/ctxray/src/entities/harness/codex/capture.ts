import { join } from "node:path";
import type { Exchange, ToolCall } from "#shared/contract/index.ts";
import { codexName } from "../capture/mcp-name.ts";
import type { CaptureAdapter } from "../capture/model.ts";
import { hasCodeMode } from "./code-mode.ts";
import { codexVersion, launchCodex } from "./launch.ts";
import { probeFound, probeStep } from "./probe.ts";
import { segmentCodex } from "./segment.ts";

const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;

const shell = (cmd: string, request: Exchange): ToolCall =>
  hasCodeMode(request)
    ? { name: "exec", freeform: true, input: `text(await tools.exec_command(${JSON.stringify({ cmd })}))` }
    : { name: "exec_command", input: { cmd } };

// Codex at capture tier. It has no tools for files or skills: reading a file, a skill's SKILL.md included, is
// `cat` through its shell tool, and writing one a here-document.
export const CODEX_CAPTURE: CaptureAdapter = {
  binary: "codex",
  defaultModel: "gpt-5.5",
  sandboxesItself: true,
  version: codexVersion,
  launch: launchCodex,
  call: ({ tool, input }, work, request) => {
    if (tool === "Read" || (tool === "Skill" && typeof input["path"] === "string")) {
      return shell(`cat ${quoted(join(work, String(input["path"])))}`, request);
    }
    if (tool === "Shell") return shell(String(input["command"]), request);
    if (tool === "Write") {
      const content = String(input["content"]);
      return shell(
        `cat > ${quoted(join(work, String(input["path"])))} <<'CTXRAY_EOF'\n${content}${content.endsWith("\n") ? "" : "\n"}CTXRAY_EOF`,
        request,
      );
    }
    const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
    if (mcp) return { name: mcp[2] as string, namespace: `mcp__${mcp[1]}`, input };
    return { name: tool, input };
  },
  mcpName: codexName,
  segment: segmentCodex,
  probe: { step: probeStep, found: probeFound },
};
