import type { HarnessId } from "#shared/contract/index.ts";

// The name each harness gives itself in `clientInfo` of `initialize`, recorded from a run of each one. The
// plugin starts `ctxray mcp` without `--harness`, so the same plugin looks at Claude Code in Claude Code and at
// Codex in Codex.
const CLIENTS: Record<string, HarnessId> = {
  "claude-code": "claude-code",
  "codex-mcp-client": "codex",
  "gemini-cli-mcp-client": "gemini-cli",
  opencode: "opencode",
  Cursor: "cursor-cli",
};

// The harness behind the client that sent `initialize`, or undefined for any other message or client.
export const clientHarness = (message: unknown): HarnessId | undefined => {
  const { method, params } = (message ?? {}) as { method?: unknown; params?: { clientInfo?: { name?: unknown } } };
  if (method !== "initialize") return undefined;
  const info = params?.clientInfo;
  return typeof info?.name === "string" && Object.hasOwn(CLIENTS, info.name) ? CLIENTS[info.name] : undefined;
};
