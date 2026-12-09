import { realpathSync } from "node:fs";
import { join, posix } from "node:path";
import type { CommandEntry, SkillEntry } from "#shared/contract/index.ts";
import type { Skill } from "../inventory.ts";
import { withoutCanaries } from "./canary.ts";
import type { Count, LoadoutInput } from "./loadout.ts";
import type { Segment } from "./model.ts";
import { isOwnSegment, isOwnSkill } from "./own.ts";
import { projectPath } from "./sections.ts";

const tokensOf = (segment: Segment, count: Count) => count(withoutCanaries(segment.text));

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

// Codex names a skill by its real path: through a linked `.agents/skills` it names the folder the link leads to.
const sameFile = (work: string, skill: Skill, source: string | undefined) =>
  source !== undefined && real(join(work, skill.path)) === real(source);

// The listed skill's path. Most harnesses name the file, and that's the path, whatever L3 expects. Claude Code
// names only the skill: L3's skill of that name is the best guess. OpenCode takes either of two skills that
// share a name in one folder, like `.claude/skills` and `.agents/skills`, so the snapshot keeps L3's.
const pathOf = (input: LoadoutInput, segment: Segment, skill: Skill | undefined) => {
  const twin = input.predicted.skills.listed.find((one) => one.name === skill?.name);
  if (segment.source === undefined) return twin?.path ?? skill?.path;
  if (input.harness.name !== "opencode") return skill?.path;
  const same = twin && input.inventory.skills.find((one) => one.path === twin.path)?.dir === skill?.dir;
  return same ? twin?.path : skill?.path;
};

export const skillsOf = (input: LoadoutInput, count: Count) => {
  const { inventory, segments, work } = input;
  const sourceOf = (segment: Segment) => (segment.source ? projectPath(work, segment.source) : undefined);
  const isCommand = (name: string) =>
    inventory.commands.some((command) => command.name === name) &&
    !inventory.skills.some((skill) => skill.name === name);
  const listed: SkillEntry[] = [];
  const loaded: SkillEntry[] = [];
  const commands: CommandEntry[] = [];
  for (const segment of segments.filter((one) => one.component === "skills")) {
    const id = segment.id.replace(/^loaded:/, "");
    const skill = inventory.skills.find(
      (one) =>
        one.path === sourceOf(segment) ||
        posix.dirname(one.path) === id ||
        (!segment.source && one.name === id) ||
        sameFile(work, one, segment.source),
    );
    const again = loaded.find((one) => one.path === (skill?.path ?? id));
    if (segment.id.startsWith("loaded:") && again) {
      // The same skill read twice is one skill, with the tokens of both reads.
      again.tokens = (again.tokens ?? 0) + tokensOf(segment, count);
    } else if (segment.id.startsWith("loaded:")) {
      loaded.push({
        name: skill?.name ?? posix.basename(id),
        path: skill?.path ?? id,
        ...(isOwnSegment(segment, input.own ?? []) && { own: true }),
        tokens: tokensOf(segment, count),
      });
    } else if (isCommand(id)) {
      commands.push({ name: id, path: inventory.commands.find((command) => command.name === id)?.path });
    } else {
      // A skill the project doesn't hold ships with the harness, like Codex's `.system` ones.
      const path = pathOf(input, segment, skill) ?? "";
      const builtin = skill === undefined;
      const own = isOwnSkill(id);
      listed.push({
        name: id,
        path,
        ...(builtin && { builtin }),
        ...(own && { own }),
        tokens: tokensOf(segment, count),
      });
    }
  }
  return { listed, loaded, commands };
};
