import { stat } from "node:fs/promises";
import { join } from "node:path";
import type { Project } from "../project.ts";
import { type Script, scriptOf, shellWords } from "./scripts.ts";

// `from`: the 1-based line the entry starts on, so a script two entries share is found in each one's own text.
export type Started = { file: string; words: string[]; base: string; label?: string; from?: number };
export type ScriptState = "missing" | "notExecutable";

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const strings = (value: unknown) => (Array.isArray(value) ? value.map(String) : undefined);

// The folder a config belongs to: `.claude/settings.json` and `.codex/config.toml` speak for the folder above.
export const ownerOf = (path: string) => {
  const parts = path.split("/").slice(0, -1);
  if (parts.at(-1)?.startsWith(".")) parts.pop();
  return parts.join("/");
};

export const parseConfig = (path: string, text: string): Record<string, unknown> => {
  try {
    return record(path.endsWith(".toml") ? Bun.TOML.parse(text) : Bun.JSONC.parse(text));
  } catch {
    return {}; // bad-json and bad-toml report it
  }
};

// A command entry: `command` with `args` runs as is, `command` alone through a shell, a list (OpenCode) as is.
export const wordsOf = (entry: Record<string, unknown>): string[] | undefined => {
  const command = entry["command"];
  if (Array.isArray(command)) return command.map(String);
  if (typeof command !== "string") return undefined;
  const args = strings(entry["args"]);
  return args ? [command, ...args] : shellWords(command);
};

// Every object under `value` that runs a command: hooks nest them in events and matchers, each harness its way.
export const commandsIn = (value: unknown): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(commandsIn);
  const entry = record(value);
  const own =
    typeof entry["command"] === "string" && !["prompt", "agent", "mcp_tool", "http"].includes(String(entry["type"]));
  return [
    ...(own ? [entry] : []),
    ...Object.values(entry)
      .filter((one) => typeof one === "object")
      .flatMap(commandsIn),
  ];
};

const PLATFORM_HAS_MODES = process.platform !== "win32";

const stateOf = async (project: Project, script: Script): Promise<ScriptState | undefined> => {
  const info = await stat(join(project.root, script.path)).catch(() => undefined);
  if (!info?.isFile()) return "missing";
  // Windows has no execute bit, and an interpreter needs none.
  return script.direct && PLATFORM_HAS_MODES && (info.mode & 0o111) === 0 ? "notExecutable" : undefined;
};

export type ScriptFinding = { file: string; line?: number; script: string; state: ScriptState; label?: string };

export const checkStarted = async (project: Project, started: readonly Started[]): Promise<ScriptFinding[]> => {
  const files = [...new Set(started.map(({ file }) => file))];
  const texts = new Map(files.map((file, index) => [file, index]));
  const read = await project.readAll(files);
  // Entries come in the order of their file: one with no `from` looks past the line the one before it took.
  const taken = new Map<string, number>();
  const placed = started.map(({ file, words, base, label, from }) => {
    const script = scriptOf(words, base);
    if (!script) return undefined;
    const lines = (read[texts.get(file) ?? 0] ?? "").split("\n");
    const name = script.path.split("/").at(-1) ?? script.path;
    const start = from ? from - 1 : (taken.get(`${file}\0${name}`) ?? 0);
    const index = lines.findIndex((line, at) => at >= start && line.includes(name));
    if (index !== -1) taken.set(`${file}\0${name}`, index + 1);
    return { file, label, script, index };
  });
  const found = await Promise.all(
    placed.map(async (one) => {
      if (!one) return [];
      const { file, label, script, index } = one;
      const state = await stateOf(project, script);
      if (!state) return [];
      return [
        { file, script: script.path, state, ...(index === -1 ? {} : { line: index + 1 }), ...(label ? { label } : {}) },
      ];
    }),
  );
  return found.flat();
};
