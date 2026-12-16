import { posix } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import type { Edit, FileView, Fixer } from "../fix/model.ts";
import type { Problem } from "../inventory.ts";
import { readersOf } from "../locations.ts";
import { PROFILES } from "../profiles.ts";

// The instructions file each harness reads in every folder.
const OWN_FILE: Record<HarnessId, string> = {
  "claude-code": "CLAUDE.md",
  codex: "AGENTS.md",
  "gemini-cli": "GEMINI.md",
  opencode: "AGENTS.md",
  "cursor-cli": "AGENTS.md",
};

// Skill folders a harness reads, the one every harness but Claude Code shares first.
const SKILL_ROOTS: Record<HarnessId, string[]> = {
  "claude-code": [".claude/skills"],
  codex: [".agents/skills", ".codex/skills"],
  "gemini-cli": [".agents/skills", ".gemini/skills"],
  opencode: [".agents/skills", ".opencode/skills"],
  "cursor-cli": [".agents/skills", ".cursor/skills"],
};

const INSTRUCTIONS = /(^|\/)(CLAUDE|AGENTS|GEMINI)\.md$/;
const DECISION = { skip: "fix.manual.decision" } as const;

const harnessOf = (problem: Problem) =>
  (Object.keys(PROFILES) as HarnessId[]).find((id) => PROFILES[id].title === problem.params["harness"]);

const linkTo = (path: string, target: string): Edit => ({
  kind: "link",
  path,
  target: posix.relative(posix.dirname(path), target),
});

// The harness gets the file through a symlink under the name it reads, when that name is free. A file there
// already says something else, and which text stays is the team's call. With CLAUDE.md and AGENTS.md side by
// side, the link leads to AGENTS.md, the file most harnesses read.
const linkFile = (id: HarnessId, path: string, files: FileView) => {
  const dir = posix.dirname(path);
  const at = (name: string) => (dir === "." ? name : `${dir}/${name}`);
  const own = at(OWN_FILE[id]);
  if (!readersOf(own).includes(id)) return DECISION;
  if (files.taken(own)) return { skip: "fix.differsTaken" as const, params: { path: own } };
  const shared = at("AGENTS.md");
  const target = files.taken(shared) && !readersOf(shared).includes(id) ? shared : path;
  return { edits: [linkTo(own, target)] };
};

// A skill's folder from the skills root, like `deploy` or `payments/refunds`.
const folderOf = (root: string, member: string) => posix.dirname(member).slice(root.length + 1);

// The skills go into the first folder the harness reads them all from, one it has already in preference. A
// folder that isn't there yet becomes a link to the whole root, when the harness misses every skill of it.
// Otherwise each skill gets a link of its own, and a name already there stays as it is. A folder that is a
// symlink itself takes no links: they would land in the folder it points to, for another harness to read.
const linkSkills = (id: HarnessId, problem: Problem, files: FileView) => {
  const root = problem.path;
  const members = problem.members ?? [];
  const base = posix.dirname(posix.dirname(root));
  const at = (folder: string) => (base === "." ? folder : `${base}/${folder}`);
  const reads = (candidate: string) =>
    candidate !== root &&
    members.every((member) => readersOf(`${candidate}/${folderOf(root, member)}/SKILL.md`).includes(id));
  const candidates = SKILL_ROOTS[id].map(at).filter(reads);
  const free = candidates.filter((candidate) => files.linked(candidate) === undefined);
  const into = free.find((candidate) => files.taken(candidate)) ?? free[0];
  const link = candidates.map((candidate) => files.linked(candidate)).find((found) => found !== undefined);
  if (into === undefined)
    return link === undefined ? DECISION : { skip: "fix.linkedFolder" as const, params: { path: link } };
  const whole = members.length === files.under(root).filter((file) => file.endsWith("/SKILL.md")).length;
  if (whole && !files.taken(into)) return { edits: [linkTo(into, root)] };
  const edits = members
    .map((member) => folderOf(root, member))
    .filter((folder) => !files.taken(`${into}/${folder}`))
    .map((folder) => linkTo(`${into}/${folder}`, `${root}/${folder}`));
  return edits.length > 0 ? { edits } : { skip: "fix.taken" as const, params: { path: into } };
};

// `harness-differences`: a harness of the run misses a file or skills the others read. A symlink gives it the
// same text under a name it reads, so one file stays the source. Rules of one harness's own format and
// differing texts stay for the team.
export const fixHarnessDifferences: Fixer = {
  fix: (problem, files) => {
    const id = harnessOf(problem);
    if (id === undefined) return DECISION;
    if (problem.members !== undefined) return linkSkills(id, problem, files);
    return INSTRUCTIONS.test(problem.path) ? linkFile(id, problem.path, files) : DECISION;
  },
};

// `unread`: skills in .github/skills, which only GitHub Copilot reads, get linked into the folders the harness
// reads, as missing skills do. Any other unread file needs someone who knows where it belongs.
export const fixUnread: Fixer = {
  only: (problem) => problem.key === "reach.copilotSkills",
  fix: (problem, files) => {
    const id = harnessOf(problem);
    return id === undefined ? DECISION : linkSkills(id, problem, files);
  },
};
