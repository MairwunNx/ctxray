import { renameFrontmatterKey } from "#shared/markdown/index.ts";
import { type Fixer, NOTHING, writeText } from "../fix/model.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import type { Project } from "../project.ts";
import { type FieldKind, KNOWN_FIELDS, suggestField } from "./fields.ts";

type Key = { field: string; line: number };

// Top-level keys of the frontmatter, by line: indented lines and list items belong to the key above.
const frontmatterKeys = (text: string): Key[] => {
  const lines = text.replace(/^\u{FEFF}/u, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return [];
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end === -1) return [];
  return lines.slice(1, end).flatMap((line, index) => {
    const match = /^([^\s#:'"-][^:]*?)\s*:/.exec(line);
    return match?.[1] ? [{ field: match[1], line: index + 2 }] : [];
  });
};

// Top-level TOML keys, up to the first table.
const tomlKeys = (text: string): Key[] => {
  const lines = text.split(/\r?\n/);
  const table = lines.findIndex((line) => /^\s*\[/.test(line));
  return lines.slice(0, table === -1 ? lines.length : table).flatMap((line, index) => {
    const match = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(line);
    return match?.[1] ? [{ field: match[1], line: index + 1 }] : [];
  });
};

const renameTomlKey = (text: string, from: string, to: string, line: number) => {
  const lines = text.split("\n");
  const pattern = new RegExp(`^(\\s*)${from.replace(/[-]/g, "\\-")}(?=\\s*=)`);
  if (!pattern.test(lines[line - 1] ?? "")) return undefined;
  lines[line - 1] = (lines[line - 1] ?? "").replace(pattern, `$1${to}`);
  return lines.join("\n");
};

// `unknown-field`: the field takes the name it likely meant, unless the file already has a field of that name.
export const fixUnknownField: Fixer = {
  fix: ({ path, params, line }, files) => {
    const [field, suggestion, text] = [String(params["field"]), String(params["suggestion"]), files.text(path)];
    if (text === undefined || line === undefined) return NOTHING;
    const toml = path.endsWith(".toml");
    const keys = (toml ? tomlKeys(text) : frontmatterKeys(text)).map((key) => key.field);
    if (keys.includes(suggestion)) return { skip: "fix.fieldTaken", params: { field: suggestion } };
    const fixed = toml
      ? renameTomlKey(text, field, suggestion, line)
      : renameFrontmatterKey(text, field, suggestion, line);
    return fixed === undefined ? NOTHING : { edits: [writeText(path, fixed)] };
  },
};

// Cursor's CLI reads no frontmatter from a command, and Claude Code's rules have `rule-field`.
const kindOf = (path: string, command: boolean): FieldKind | undefined => {
  if (/(?:^|\/)SKILL\.md$/.test(path)) return "skill";
  if (/(?:^|\/)\.cursor\/rules\/.+\.mdc$/i.test(path)) return "cursor-rule";
  if (/(?:^|\/)\.gemini\/commands\/.+\.toml$/.test(path)) return "gemini-command";
  if (command && /\.md$/.test(path) && !/(?:^|\/)\.cursor\/commands\//.test(path)) return "command";
  return undefined;
};

// `unknown-field`: a field no harness reads that looks like one they do, with the field it likely meant.
export const unknownFields = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const commands = new Set(inventory.commands.map((command) => command.path));
  const files = [
    ...new Set([
      ...inventory.skills.map((skill) => skill.path),
      ...inventory.instructions.map((rule) => rule.path),
      ...commands,
    ]),
  ].flatMap((path) => {
    const kind = kindOf(path, commands.has(path));
    return kind ? [{ path, kind }] : [];
  });
  const texts = await project.readAll(files.map(({ path }) => path));
  return files.flatMap(({ path, kind }, index) => {
    const text = texts[index] ?? "";
    const keys = kind === "gemini-command" ? tomlKeys(text) : frontmatterKeys(text);
    return keys.flatMap(({ field, line }) => {
      const suggestion = suggestField(field, KNOWN_FIELDS[kind]);
      return suggestion ? [problem("lint.unknownField", "warning", path, { field, suggestion }, line)] : [];
    });
  });
};
