import { splitFrontmatter } from "./frontmatter.ts";

// Small edits to a file's frontmatter that keep every other byte: its line endings, its byte order mark,
// the order and the comments of its fields.

// The lines between the `---` lines, as indexes into the file's lines.
const blockOf = (lines: readonly string[]) => {
  if (!/^\u{FEFF}?---[ \t]*\r?$/u.test(lines[0] ?? "")) return undefined;
  const end = lines.findIndex((line, index) => index > 0 && /^---[ \t]*\r?$/.test(line));
  return end === -1 ? undefined : { start: 1, end };
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Rewrites the first top-level line that matches, on `line` (from 1) when given, or answers undefined.
const rewrite = (text: string, pattern: RegExp, replace: (line: string) => string, line?: number) => {
  const lines = text.split("\n");
  const block = blockOf(lines);
  if (!block) return undefined;
  for (let index = block.start; index < block.end; index++) {
    if (line !== undefined && index !== line - 1) continue;
    const current = lines[index] ?? "";
    if (!pattern.test(current)) continue;
    lines[index] = replace(current);
    return lines.join("\n");
  }
  return undefined;
};

// `desciption: x` becomes `description: x`.
export const renameFrontmatterKey = (text: string, from: string, to: string, line?: number): string | undefined => {
  const pattern = new RegExp(`^${escaped(from)}(?=[ \\t]*:)`);
  return rewrite(text, pattern, (current) => current.replace(pattern, to), line);
};

// `alwaysApply: "true"` becomes `alwaysApply: true` with `raw` "true".
export const setFrontmatterValue = (text: string, key: string, raw: string): string | undefined => {
  const pattern = new RegExp(`^(${escaped(key)}[ \\t]*:)[ \\t]*.*?(\\r?)$`);
  return rewrite(text, pattern, (current) => current.replace(pattern, `$1 ${raw}$2`));
};

const LOOSE_LINE = /^([A-Za-z][\w-]*):[ \t]+(.*?)[ \t]*(\r?)$/;

// What strict YAML reads from one line, or undefined when it can't.
const strictValue = (key: string, value: string): string | undefined => {
  try {
    const data = Bun.YAML.parse(`${key}: ${value}`) as Record<string, unknown> | null;
    return data && key in data ? String(data[key]) : undefined;
  } catch {
    return undefined;
  }
};

// Frontmatter that only a line-by-line reader takes, made valid YAML by quoting the values YAML reads
// differently or not at all. Undefined unless the result parses and every field reads as the harness read it.
export const quoteLooseFrontmatter = (text: string): string | undefined => {
  const bom = text.startsWith("\u{FEFF}") ? "\u{FEFF}" : "";
  const rest = text.slice(bom.length);
  const before = splitFrontmatter(rest);
  if (!before.loose) return undefined;
  const lines = rest.split("\n");
  const block = blockOf(lines);
  if (!block) return undefined;
  for (let index = block.start; index < block.end; index++) {
    const match = LOOSE_LINE.exec(lines[index] ?? "");
    const [key, value, cr] = [match?.[1] ?? "", match?.[2] ?? "", match?.[3] ?? ""];
    // Quoted already, or a block scalar whose lines below belong to it.
    if (!match || value === "" || /^["'|>]/.test(value) || strictValue(key, value) === value) continue;
    lines[index] = `${key}: ${JSON.stringify(value)}${cr}`;
  }
  const after = splitFrontmatter(lines.join("\n"));
  if (after.error !== undefined) return undefined;
  const same = Object.entries(before.data).every(([key, value]) => String(after.data[key]) === String(value));
  return same ? bom + lines.join("\n") : undefined;
};
