import { posix } from "node:path";
import type { Json } from "#shared/contract/index.ts";
import { canariesIn } from "./canary.ts";
import { projectPath } from "./sections.ts";

const list = (value: unknown) => (Array.isArray(value) ? (value as Json[]) : []);

// The input of each tool call, by its id, in every wire: Chat Completions `tool_calls`, Anthropic `tool_use`
// blocks, Gemini `functionCall` parts.
export const toolInputs = (messages: readonly Json[]) =>
  new Map<string, unknown>(
    messages.flatMap((message) => [
      ...list(message["tool_calls"]).map(
        (call) => [String(call["id"]), (call["function"] as Json)?.["arguments"]] as const,
      ),
      ...list(message["content"])
        .filter((block) => block["type"] === "tool_use")
        .map((block) => [String(block["id"]), block["input"]] as const),
      ...list(message["parts"]).flatMap((part) => {
        const call = part["functionCall"] as Json | undefined;
        return call ? [[String(call["id"]), call["args"]] as const] : [];
      }),
    ]),
  );

// The path a tool call's input names, like `"file_path":"/work/.claude/skills/refunds/SKILL.md"` or
// `cat .agents/skills/refunds/SKILL.md`.
const SKILL_PATH = /(?:^|[\s'"=])([^\s'"]*?[^\s'"/]+)\/SKILL\.md\b/;
// The skill's `name` in the output, with or without a read tool's line number: `2\tname:`, `2|name:`, `2: name:`.
const FRONTMATTER = /^\s*(?:\d+\s*[|→\t:]\s*)?name:\s*\S/m;

// A model may read a skill's SKILL.md like any file, through a read tool or a shell command like `cat`, and
// Codex and Cursor CLI have no other way: that read is the skill's body in the context. The canary at the end of
// the file names the skill, else the path in the call's input does. A command that only names the file, like
// `find` or a patch, or a read that failed, shows no frontmatter. Returns the skill's folder.
export const skillRead = (input: unknown, output: unknown, work: string): string | undefined => {
  if (typeof output !== "string" || !FRONTMATTER.test(output)) return undefined;
  const canary = canariesIn(output).find((path) => path === "SKILL.md" || path.endsWith("/SKILL.md"));
  if (canary !== undefined) return posix.dirname(canary);
  const named = SKILL_PATH.exec(typeof input === "string" ? input : JSON.stringify(input ?? ""))?.[1];
  return named === undefined ? undefined : projectPath(work, named);
};
