import type { Instruction, Inventory, Skill } from "../inventory.ts";
import { codexStaticListing, type Listing, listedEntry } from "../listing.ts";
import { chainTo } from "../project.ts";
import {
  createRules,
  listingLine,
  type Scope,
  type StaticLoadout,
  tokenCounterOf,
  withTokens,
} from "../static-loadout.ts";

// What fits into the byte budget: the file that crosses it gets cut, the ones after it stay out.
export const withinBudget = (chain: readonly Instruction[], budget: number) => {
  let used = 0;
  const kept: { instruction: Instruction; text: string; cut: boolean }[] = [];
  for (const instruction of chain) {
    if (used >= budget) break;
    const bytes = Buffer.from(instruction.text);
    const text = bytes.subarray(0, budget - used).toString();
    kept.push({ instruction, text, cut: bytes.length > budget - used });
    used += bytes.length;
  }
  return kept;
};

// Codex lists a SKILL.md once, whatever links lead to it, under its path in `.codex/skills` first, the root it
// reads before `.agents/skills` (0.175 runs). Copies and skills that share a name all stay.
const OWN = /^\.codex\/skills\//;
const oncePerFile = (skills: readonly Skill[]): Skill[] => {
  const ordered = [
    ...skills.filter((skill) => OWN.test(skill.path)),
    ...skills.filter((skill) => !OWN.test(skill.path)),
  ];
  const first = new Map<string, Skill>();
  for (const skill of ordered)
    if (!first.has(skill.identity ?? skill.path)) first.set(skill.identity ?? skill.path, skill);
  return skills.filter((skill) => first.get(skill.identity ?? skill.path) === skill);
};

// What the chain and the listing come to for a cwd. The files the agent works with change neither, and a glob
// in resolve() asks once per file: 50,000 files built the same listing 50,000 times.
type Fixed = { kept: ReturnType<typeof withinBudget>; skills: Inventory["skills"]; listing: Listing };
const fixedOf = new WeakMap<Inventory, Map<string, Fixed>>();

const fixed = (inventory: Inventory, cwd: string): Fixed => {
  const known = fixedOf.get(inventory) ?? new Map<string, Fixed>();
  fixedOf.set(inventory, known);
  const found = known.get(cwd);
  if (found) return found;
  const chain = chainTo(cwd);
  const files = chain.flatMap((dir) => inventory.instructions.filter((file) => file.dir === dir));
  // `.agents/skills` from the cwd up to the root, plus the project's `.codex/skills`.
  const skills = oncePerFile(inventory.skills.filter((skill) => skill.listed && chain.includes(skill.dir)));
  const made = {
    kept: withinBudget(files, inventory.budget ?? Number.POSITIVE_INFINITY),
    skills,
    listing: codexStaticListing(skills),
  };
  known.set(cwd, made);
  return made;
};

// Emulates Codex 0.169 (ADR 0006): the AGENTS.md chain from the root down to the cwd is fixed at session
// start, so the files the agent works with change nothing.
export const resolveCodex = (inventory: Inventory, { cwd }: Scope): StaticLoadout => {
  const counter = tokenCounterOf("codex");
  const { rules, add } = createRules(counter);
  const { kept, skills, listing } = fixed(inventory, cwd);
  for (const { instruction, text } of kept) add(instruction.path, "always", "cwd", text);
  return withTokens(
    {
      harness: "codex",
      cwd,
      rules,
      skills: {
        listed: skills.map((skill, index) => listedEntry(skill, listing, index, counter.count)),
        loaded: [],
      },
      mcp: { servers: inventory.mcp.filter((server) => server.enabled).map(({ name }) => ({ name })), tools: [] },
      commands: [],
    },
    [],
  );
};
