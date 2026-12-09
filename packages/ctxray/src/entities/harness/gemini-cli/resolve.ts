import type { Instruction, Inventory, Skill } from "../inventory.ts";
import { chainTo, isInside, joinPath, parentDirs } from "../project.ts";
import {
  createRules,
  listingLine,
  type Scope,
  type StaticLoadout,
  tokenCounterOf,
  withTokens,
} from "../static-loadout.ts";
import { DEFAULT_CONTEXT_FILE } from "./discover.ts";

// Gemini CLI lists one skill per `name`: `.agents/skills` beats `.gemini/skills` (its docs and 0.73
// `addSkillsWithPrecedence`), and inside one folder the first folder by path wins, as runs of 0.73 showed.
const AGENTS = /(^|\/)\.agents\/skills\//;
const oneByName = (skills: readonly Skill[]): Skill[] => {
  const rank = (skill: Skill) => (AGENTS.test(skill.path) ? 1 : 0);
  const winner = new Map<string, Skill>();
  for (const skill of skills) {
    const held = winner.get(skill.name);
    if (held === undefined || rank(skill) > rank(held) || (rank(skill) === rank(held) && skill.path < held.path)) {
      winner.set(skill.name, skill);
    }
  }
  return skills.filter((skill) => winner.get(skill.name) === skill);
};

// Emulates Gemini CLI 0.68 (ADR 0007): context files from the git root down to the cwd load at launch, sorted
// by path. Once a tool touches a file below the cwd, the context files between the cwd and that file join the
// tool's result. Settings, skills, and commands come only from the cwd's own `.gemini/` and `.agents/`.
export const resolveGeminiCli = (inventory: Inventory, { cwd, files }: Scope): StaticLoadout => {
  const names = [DEFAULT_CONTEXT_FILE, ...(inventory.contextFiles?.[cwd] ?? [])];
  const counter = tokenCounterOf("gemini-cli");
  const { rules, add: addRule } = createRules(counter);
  const byPath = new Map(inventory.instructions.map((file) => [file.path, file]));
  const add = (instruction: Instruction, activation: "always" | "path", reason: string) => {
    addRule(instruction.path, activation, reason, instruction.text);
    for (const path of instruction.imports) {
      const imported = byPath.get(path);
      if (imported) add(imported, activation, `import:${instruction.path}`);
    }
  };
  // A file that loaded under one name doesn't load again under another: the first from the root down, in the
  // order of the names, keeps its path.
  const loaded = new Set<string>();
  const fresh = (file: Instruction) => {
    const key = file.identity ?? file.path;
    if (loaded.has(key)) return false;
    loaded.add(key);
    return true;
  };
  const contextIn = (dirs: readonly string[]): Instruction[] =>
    dirs
      .flatMap((dir) => names.flatMap((name) => byPath.get(joinPath(dir, name)) ?? []))
      .filter((file) => file.kind !== "import" && fresh(file))
      .sort((a, b) => (a.path < b.path ? -1 : 1));

  for (const file of contextIn(chainTo(cwd))) add(file, "always", "cwd");
  for (const file of files.filter((one) => isInside(one, cwd))) {
    const below = parentDirs(file).filter((dir) => isInside(dir, cwd));
    for (const found of contextIn(below)) add(found, "path", `nested:${file}`);
  }

  const settings = joinPath(cwd, ".gemini/settings.json");
  const skills = oneByName(inventory.skills.filter((skill) => skill.listed && skill.dir === cwd));
  return withTokens(
    {
      harness: "gemini-cli",
      cwd,
      rules,
      skills: {
        listed: skills.map((skill) => ({
          name: skill.name,
          path: skill.path,
          tokens: counter.count(listingLine(skill.name, skill.description)),
        })),
        loaded: [],
      },
      mcp: {
        servers: inventory.mcp
          .filter((server) => server.enabled && server.path === settings)
          .map(({ name }) => ({ name })),
        tools: [],
      },
      // Commands expand on the client: their text reaches the model as the prompt, never as a listing.
      commands: inventory.commands.filter((command) => command.dir === cwd).map(({ name, path }) => ({ name, path })),
    },
    [],
    {},
    counter,
  );
};
