// The frontmatter fields the harnesses read, by file kind, from their builds (Claude Code 2.1.330, Codex 0.171,
// Gemini CLI 0.70, OpenCode 1.19.6, Cursor CLI 2026.11.22) and the Agent Skills spec. A field leaves the union
// only when no harness reads it: every one ignores what it doesn't know.
const SPEC = ["name", "description", "license", "compatibility", "metadata", "allowed-tools"];
const CLAUDE_CODE = [
  ...["allowed-tools", "disallowed-tools", "disallowedTools", "argument-hint", "arguments", "when_to_use"],
  ...["version", "model", "effort", "disable-model-invocation", "user-invocable", "hooks", "context", "agent"],
  ...["background", "shell", "paths", "created_by", "improved_by", "fallback"],
];
const CURSOR_SKILL = ["alwaysApply", "argument-hint", "paths", "globs", "environments", "disabled-environments"];
const OPENCODE_COMMAND = ["agent", "model", "variant", "subtask", "template"];

export type FieldKind = "skill" | "command" | "cursor-rule" | "gemini-command";

export const KNOWN_FIELDS: Record<FieldKind, ReadonlySet<string>> = {
  skill: new Set([...SPEC, ...CLAUDE_CODE, ...CURSOR_SKILL, "slash"]),
  command: new Set([...SPEC, ...CLAUDE_CODE, ...OPENCODE_COMMAND]),
  "cursor-rule": new Set(["description", "globs", "alwaysApply", "metadata"]),
  "gemini-command": new Set(["prompt", "description"]),
};

const normal = (field: string) => field.toLowerCase().replace(/[-_\s]/g, "");

const distance = (a: string, b: string) => {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
};

// The known field a typo most likely meant: another case or separator, a missing or extra `s`, or a letter or
// two off. A field like `tags` that resembles nothing known stays quiet: people keep their own metadata there.
export const suggestField = (field: string, known: ReadonlySet<string>): string | undefined => {
  if (known.has(field)) return undefined;
  const fields = [...known];
  const same = fields.find((one) => normal(one) === normal(field));
  if (same !== undefined) return same;
  if (known.has(`${field}s`)) return `${field}s`;
  if (field.endsWith("s") && known.has(field.slice(0, -1))) return field.slice(0, -1);
  const limit = normal(field).length >= 6 ? 2 : 1;
  const scored = fields
    .map((one) => ({ one, score: distance(normal(field), normal(one)) }))
    .filter(({ score }) => score <= limit)
    .sort((a, b) => a.score - b.score);
  return scored[0]?.one;
};
