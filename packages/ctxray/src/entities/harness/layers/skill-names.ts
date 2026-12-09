import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { inParallel } from "#shared/infra/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { PROFILES } from "../profiles.ts";
import type { Project } from "../project.ts";
import { clashesOf } from "./skill-clash.ts";

// The Agent Skills format: lowercase letters, digits, and single hyphens, up to 64 characters.
const PORTABLE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const textOf = ({ description, body }: Inventory["skills"][number]) =>
  `${description}\n${body}`.replace(/\s+/g, " ").trim();

// Two skills a harness takes for one, with different texts, leave the model one text or two under one name.
// The finding says which, by the harness's own way with them (skill-clash.ts).
export const skillNames = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const reals = await inParallel(inventory.skills, ({ path }) => realpath(join(project.root, path)).catch(() => path));
  const entries = inventory.skills.map((skill, index) => ({
    ...skill,
    real: reals[index] ?? skill.path,
    text: textOf(skill),
  }));
  const harness = PROFILES[inventory.harness].title;
  const clashes = clashesOf(inventory.harness, entries).map(({ key, path, other, dir }) => {
    const name = inventory.skills.find((skill) => skill.path === path)?.name ?? "";
    return problem(key, "warning", path, { name, other, harness, ...(dir !== undefined && { dir }) });
  });
  const names = inventory.skills
    .filter(({ name }) => !PORTABLE_NAME.test(name) || name.length > 64)
    .map(({ name, path }) => problem("lint.skillName", "warning", path, { name }));
  return [...names, ...clashes];
};
