import type { MessageKey } from "#shared/i18n/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { PROFILES } from "../profiles.ts";
import { BUILTINS, type Outcome } from "./builtins.ts";

const KEYS: Record<Outcome, [MessageKey, Problem["severity"]]> = {
  hides: ["lint.builtinHidden", "warning"],
  wins: ["lint.builtinWins", "error"],
  renames: ["lint.builtinRenamed", "warning"],
  clash: ["lint.builtinClash", "warning"],
};

// `builtin-command`: a project command or skill named like a built-in slash command of the harness.
export const builtinCommands = (inventory: Inventory): Problem[] => {
  const builtins = BUILTINS[inventory.harness];
  if (!builtins) return [];
  const key = (name: string) => (builtins.caseless ? name.toLowerCase() : name);
  const outcomes = new Map<string, Outcome>();
  for (const set of [builtins.also, builtins.aliases, builtins])
    for (const name of set?.names ?? []) outcomes.set(key(name), set?.outcome ?? builtins.outcome);
  // Gemini CLI numbers a skill that clashes, /init1, and prefixes a command, /workspace.init.
  const items = [
    ...inventory.commands.map(({ name, path }) => ({ name, path, renamed: `workspace.${name}` })),
    ...(builtins.skills ? inventory.skills : []).map(({ name, path }) => ({ name, path, renamed: `${name}1` })),
  ];
  const harness = PROFILES[inventory.harness].title;
  return items.flatMap(({ name, path, renamed }) => {
    const outcome = outcomes.get(key(name));
    if (outcome === undefined) return [];
    const [message, severity] = KEYS[outcome];
    return [problem(message, severity, path, { harness, name, renamed })];
  });
};
