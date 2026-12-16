import { expect, test } from "bun:test";
import { ENDPOINTS } from "./endpoints.ts";

// Claude Code 2.1.346 sends a system message with `output_config` and `thinking.display: "updates"`, and
// count_tokens refuses both with 400.
test("Anthropic counts a Claude Code request without the fields count_tokens refuses", () => {
  const body = {
    model: "claude-haiku-5-5",
    system: [{ type: "text", text: "You are Claude Code." }],
    messages: [
      { role: "user", content: "hi" },
      { role: "system", content: [{ type: "text", text: "# Environment" }], output_config: { effort: "medium" } },
    ],
    thinking: { type: "adaptive", display: "updates" },
    output_config: { effort: "medium" },
    max_tokens: 32_000,
  };
  expect(ENDPOINTS.anthropic?.request(body, "claude-haiku-5-5")).toEqual({
    model: "claude-haiku-5-5",
    system: [{ type: "text", text: "You are Claude Code." }],
    messages: [
      { role: "user", content: "hi" },
      { role: "system", content: [{ type: "text", text: "# Environment" }] },
    ],
    thinking: { type: "adaptive" },
  });
});
