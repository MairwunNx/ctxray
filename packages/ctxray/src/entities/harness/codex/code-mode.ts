import type { Exchange, Json } from "#shared/contract/index.ts";

// Classic models get `exec_command`, code-mode models only a freeform `exec` that runs JavaScript (ADR 0006).
export const hasCodeMode = (request: Exchange) => {
  const items = Array.isArray(request.body["input"]) ? (request.body["input"] as Json[]) : [];
  return !Array.isArray(request.body["tools"]) && items.some((item) => item["type"] === "additional_tools");
};
