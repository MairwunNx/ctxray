import { posix } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import { splitFrontmatter, textOf } from "#shared/markdown/index.ts";
import { type Inventory, type Problem, problem, type Severity } from "../inventory.ts";
import { isAgentFile, readersOf, tooDeepIn } from "../locations.ts";
import { PROFILES } from "../profiles.ts";
import { dirOf, isInside, type Project } from "../project.ts";
import { type NearMiss, nearMiss } from "./near-miss.ts";
import { comparable, indexReach, type ReachIndex } from "./reach-index.ts";
import { checkSharing } from "./sharing.ts";

const SKILL = /(^|\/)SKILL\.md$/;
// GitHub Copilot reads skills here, no harness ctxray runs does: their fix links them where the run's harnesses look.
const COPILOT = /^\.github\/skills\/.+\/SKILL\.md$/;
// A skill reports under its skills folder, however deep it sits: `.claude/skills` for `.claude/skills/g/h/x/SKILL.md`.
const SKILLS_ROOT = /^((?:.*?\/)?\.(?:agents|claude|codex|cursor|gemini|opencode)\/skills?)\/.+\/SKILL\.md$/;
const rootOf = (path: string) =>
  COPILOT.test(path) ? ".github/skills" : (SKILLS_ROOT.exec(path)?.[1] ?? posix.dirname(posix.dirname(path)));
// Markdown in these folders is written for agents, whatever its name.
const AGENT_FOLDER = /(^|\/)\.(agents|claude|codex|cursor|gemini|opencode)\//;
const FOR_PEOPLE = /(^|\/)(README|CHANGELOG|LICENSE)\.md$/i;
// Subagents and TOML commands: ctxray doesn't take them into an inventory, so their place says who reads them.
const OWN_KIND = /\/(commands?|agents?)\//;
const BY_PLACE_ONLY = /\/agents?\/[^/]+\.md$|\.toml$/;

export type ReachOptions = { differences: boolean }; // false skips “the harnesses get different instructions”

// One harness or several: the message agrees with the number, “only OpenCode reads” or “only … read”.
type Kind = "nowhere" | "copilot" | "tooDeep" | "otherHarness" | "otherHarnesses" | "differs" | "differsMany";
const KEYS: Record<Kind, { file: MessageKey; skills: MessageKey; severity: Severity }> = {
  nowhere: { file: "reach.nowhere", skills: "reach.nowhereSkills", severity: "error" },
  copilot: { file: "reach.nowhere", skills: "reach.copilotSkills", severity: "error" },
  tooDeep: { file: "reach.nowhere", skills: "reach.tooDeepSkills", severity: "error" },
  otherHarness: { file: "reach.otherHarness", skills: "reach.otherHarnessSkills", severity: "warning" },
  otherHarnesses: { file: "reach.otherHarnesses", skills: "reach.otherHarnessesSkills", severity: "warning" },
  differs: { file: "reach.differs", skills: "reach.differsSkills", severity: "warning" },
  differsMany: { file: "reach.differsMany", skills: "reach.differsManySkills", severity: "warning" },
};

const titles = (ids: readonly HarnessId[]) => ids.map((id) => PROFILES[id].title);

// Whether a harness that doesn't read the file still gets what it says: through a copy, a symlink, an import,
// or the same text in a file it does read. A skill counts when it has a skill of that name with the same text.
const covered = async (project: Project, index: ReachIndex, id: HarnessId, path: string) => {
  const text = (await project.read(path)) ?? "";
  const harness = index.of(id);
  if (SKILL.test(path)) {
    const { data, body } = splitFrontmatter(text);
    const names = [textOf(data["name"]), posix.basename(posix.dirname(path))];
    return names.some((name) => name !== undefined && harness.skills.get(name) === comparable(body));
  }
  const own = comparable(text);
  return own === "" || harness.instructions.includes(own);
};

// Skills report by folder, `.agents/skills (48)`, the rest file by file.
const createReport = (ids: readonly HarnessId[]) => {
  const found: Partial<Record<HarnessId, Problem[]>> = Object.fromEntries(ids.map((id) => [id, []]));
  const skills = new Map<
    string,
    { id: HarnessId; kind: Kind; root: string; params: Problem["params"]; members: string[] }
  >();
  const add = (id: HarnessId, path: string, kind: Kind, params: Problem["params"] = {}) => {
    if (!SKILL.test(path)) return found[id]?.push(problem(KEYS[kind].file, KEYS[kind].severity, path, params));
    const root = rootOf(path);
    const group = [id, kind, root, JSON.stringify(params)].join("\0");
    const entry = skills.get(group) ?? { id, kind, root, params, members: [] };
    entry.members.push(path);
    skills.set(group, entry);
  };
  const done = () => {
    for (const { id, kind, root, params, members } of skills.values()) {
      const grouped = problem(KEYS[kind].skills, KEYS[kind].severity, root, { ...params, count: members.length });
      found[id]?.push({ ...grouped, members });
    }
    return found;
  };
  return { add, done };
};

// A file named almost right for a harness of the run, reported to that harness with the name it looks for.
const findNearMisses = (project: Project, ids: readonly HarnessId[]) =>
  new Map(
    project.files.flatMap((path): [string, NearMiss][] => {
      const miss = nearMiss(path);
      return miss?.readers.some((id) => ids.includes(id)) ? [[path, miss]] : [];
    }),
  );

const nearMissProblems = (misses: ReadonlyMap<string, NearMiss>, id: HarnessId): Problem[] =>
  [...misses].flatMap(([path, { expected, kind, readers }]) =>
    readers.includes(id)
      ? [
          problem(kind === "case" ? "lint.letterCase" : "lint.misnamed", "error", path, {
            harness: PROFILES[id].title,
            expected,
          }),
        ]
      : [],
  );

// L1 across harnesses. Errors: agent files no harness reads at all, since they reach no model, and files named
// almost right. Warnings: files only a harness outside the run reads, and harnesses of the run that get
// different instructions or skills.
export const checkReach = async (
  project: Project,
  inventories: Partial<Record<HarnessId, Inventory>>,
  { differences }: ReachOptions = { differences: true },
): Promise<Partial<Record<HarnessId, Problem[]>>> => {
  const agentLike = (path: string) =>
    isAgentFile(path) || SKILL.test(path) || (path.endsWith(".md") && AGENT_FOLDER.test(path));
  const index = await indexReach(project, inventories, project.files.filter(agentLike));
  const { ids } = index;
  const report = createReport(ids);
  // A skill in the harness's own skills folder, deeper than it looks: the harness was meant to read it.
  const deep = (id: HarnessId, path: string) => {
    const root = SKILL.test(path) ? tooDeepIn(id, path) : undefined;
    if (root !== undefined) report.add(id, path, "tooDeep", { harness: PROFILES[id].title, root });
    return root !== undefined;
  };
  const skillFolders = project.files.filter((path) => SKILL.test(path)).map(dirOf);
  const strayMarkdown = (path: string) =>
    path.endsWith(".md") &&
    AGENT_FOLDER.test(path) &&
    !FOR_PEOPLE.test(path) &&
    !index.linked.has(path) &&
    !skillFolders.some((folder) => isInside(path, folder));
  const misses = findNearMisses(project, ids);
  const candidates = project.files.filter(
    (path) => !misses.has(path) && (isAgentFile(path) || SKILL.test(path) || strayMarkdown(path)),
  );

  for (const path of candidates) {
    const byPlace = readersOf(path);
    const readers = ids.filter((id) => index.of(id).reads(path) || (BY_PLACE_ONLY.test(path) && byPlace.includes(id)));
    if (readers.length === 0) {
      // The text may still reach every harness of the run, like an AGENTS.md that matches the CLAUDE.md.
      if ((await Promise.all(ids.map((id) => covered(project, index, id, path)))).every(Boolean)) continue;
      const elsewhere = byPlace.filter((id) => !ids.includes(id));
      for (const id of ids) {
        const kind = elsewhere.length > 1 ? "otherHarnesses" : "otherHarness";
        if (deep(id, path)) continue;
        if (elsewhere.length > 0) report.add(id, path, kind, { harnesses: titles(elsewhere) });
        else if (COPILOT.test(path)) report.add(id, path, "copilot", { harnesses: titles(ids) });
        else report.add(id, path, "nowhere");
      }
      continue;
    }
    const missing: HarnessId[] = [];
    for (const id of ids.filter((one) => !readers.includes(one))) {
      if (!(await covered(project, index, id, path)) && !deep(id, path)) missing.push(id);
    }
    // Commands and subagents are each harness's own: a harness without them has nothing to compare.
    if (!differences || OWN_KIND.test(path)) continue;
    for (const id of missing) {
      const kind = readers.length > 1 ? "differsMany" : "differs";
      report.add(id, path, kind, { harness: PROFILES[id].title, by: titles(readers) });
    }
  }
  const found = report.done();
  const unshared = await checkSharing(project, ids);
  for (const id of ids) found[id]?.push(...nearMissProblems(misses, id), ...(unshared[id] ?? []));
  return found;
};
