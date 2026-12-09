import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { inParallel } from "#shared/infra/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { isWithin, type Project } from "../project.ts";

// The Agent Skills format: lowercase letters, digits, and single hyphens, up to 64 characters.
const PORTABLE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const textOf = ({ description, body }: Inventory["skills"][number]) =>
  `${description}\n${body}`.replace(/\s+/g, " ").trim();

// Skills of one directory share a namespace, across the roots a harness reads: `.claude/skills/deploy` and
// `.agents/skills/deploy` are one name to Cursor CLI and OpenCode. A symlink from one root to the other, or a
// copy with the same text, is one skill: only two different texts under one name leave the model guessing.
export const skillNames = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const reals = await inParallel(inventory.skills, ({ path }) => realpath(join(project.root, path)).catch(() => path));
  // OpenCode reads the skills from the cwd up to the root as one set, so a folder and one above it clash too.
  const opencode = inventory.harness === "opencode";
  const clash = (a: string, b: string) => a === b || (opencode && (isWithin(a, b) || isWithin(b, a)));
  const seen: { name: string; dir: string; path: string; real: string; text: string }[] = [];
  return inventory.skills.flatMap((skill, index) => {
    const { name, path, dir } = skill;
    const found: Problem[] = [];
    if (!PORTABLE_NAME.test(name) || name.length > 64) found.push(problem("lint.skillName", "warning", path, { name }));
    const real = reals[index] ?? path;
    const text = textOf(skill);
    const first = seen.find((one) => one.name === name && clash(one.dir, dir));
    if (first === undefined) seen.push({ name, dir, path, real, text });
    else if (first.real !== real && first.text !== text && opencode)
      found.push(
        problem("lint.duplicateSkillRandom", "warning", path, { name, other: first.path, harness: "OpenCode" }),
      );
    else if (first.real !== real && first.text !== text)
      found.push(problem("lint.duplicateSkill", "warning", path, { name, other: first.path }));
    return found;
  });
};
