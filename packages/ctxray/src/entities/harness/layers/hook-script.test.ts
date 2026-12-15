import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import { hookScripts } from "./hook-script.ts";
import { runOn } from "./scripts.fixture.ts";

const claudeShape = (command: string) =>
  JSON.stringify({ hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command }] }] } }, null, 2);
const cursorShape = (command: string) =>
  JSON.stringify({ version: 1, hooks: { afterFileEdit: [{ command }] } }, null, 2);
const codexShape = (command: string) =>
  `[[hooks.PostToolUse]]\nmatcher = "Edit"\n[[hooks.PostToolUse.hooks]]\ntype = "command"\ncommand = ${JSON.stringify(command)}\n`;

const FILES: [HarnessId, string, (command: string) => string][] = [
  ["claude-code", ".claude/settings.json", claudeShape],
  ["claude-code", ".claude/settings.local.json", claudeShape],
  ["cursor-cli", ".cursor/hooks.json", cursorShape],
  ["cursor-cli", ".claude/settings.json", claudeShape],
  ["gemini-cli", ".gemini/settings.json", claudeShape],
  ["codex", ".codex/config.toml", codexShape],
  ["codex", ".codex/hooks.json", claudeShape],
];

test.each(FILES)("%s: %s runs a script that doesn't exist", async (harness, file, shape) => {
  const found = await runOn(harness, { [file]: shape('"$CLAUDE_PROJECT_DIR"/.claude/hooks/fmt.sh') }, hookScripts);
  expect(found).toHaveLength(1);
  expect(found[0]).toStartWith(`error lint.hookMissing ${file}:`);
  expect(found[0]).toEndWith(" .claude/hooks/fmt.sh");
});

// Windows has no execute bit, so the check stays quiet there.
test.skipIf(process.platform === "win32").each(FILES)(
  "%s: %s runs a script without +x",
  async (harness, file, shape) => {
    const found = await runOn(harness, { [file]: shape("./scripts/fmt.sh"), "scripts/fmt.sh": "echo\n" }, hookScripts);
    expect(found.map((line) => line.split(" ")[1])).toEqual(["lint.hookNotExecutable"]);
  },
);

test.each(FILES)("%s: %s is fine", async (harness, file, shape) => {
  const files = { "scripts/fmt.sh+x": "echo\n", "tools/check.py": "print()\n" };
  expect(await runOn(harness, { ...files, [file]: shape("./scripts/fmt.sh") }, hookScripts)).toEqual([]);
  expect(await runOn(harness, { ...files, [file]: shape("python3 tools/check.py") }, hookScripts)).toEqual([]);
  expect(await runOn(harness, { [file]: shape("npx prettier --write .") }, hookScripts)).toEqual([]);
});

test("two hooks of one missing script point at their own lines", async () => {
  const text = JSON.stringify(
    {
      hooks: {
        PreToolUse: [{ hooks: [{ type: "command", command: "./fmt.sh" }] }],
        Stop: [{ hooks: [{ type: "command", command: "./fmt.sh" }] }],
      },
    },
    null,
    2,
  );
  const lines = text
    .split("\n")
    .flatMap((line, at) => (line.includes("fmt.sh") ? [`.claude/settings.json:${at + 1}`] : []));
  const found = await runOn("claude-code", { ".claude/settings.json": text }, hookScripts);
  expect(found.map((line) => line.split(" ")[2])).toEqual(lines);
});

test("OpenCode has no command hooks", async () => {
  expect(await runOn("opencode", { ".claude/settings.json": claudeShape("./missing.sh") }, hookScripts)).toEqual([]);
});

test("Claude Code reads no hooks of Cursor", async () => {
  expect(await runOn("claude-code", { ".cursor/hooks.json": cursorShape("./missing.sh") }, hookScripts)).toEqual([]);
});
