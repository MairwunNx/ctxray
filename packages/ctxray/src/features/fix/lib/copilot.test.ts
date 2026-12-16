import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { DEFAULT_HARNESSES, openProject, ruleOf } from "#entities/harness/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import { attemptFixes } from "./attempt.ts";
import { copyForFix } from "./copy.ts";
import { type CheckSettings, checkProject, type Item } from "./findings.ts";
import { newFindings } from "./verify.ts";

const roots: string[] = [];
afterAll(() => Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))));

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\nRun the script.\n`;

const GIT = ["-c", "user.name=ctxray", "-c", "user.email=ctxray@example.com", "-c", "commit.gpgsign=false"];

const repository = async (files: Record<string, string>) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ctxray-copilot-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  await $`git init -q && git ${GIT} add -A && git ${GIT} commit -qm init`.cwd(root).quiet();
  return root;
};

const settings = (harnesses: readonly HarnessId[]): CheckSettings => ({
  harnesses,
  files: { lint: {}, limits: undefined },
  policies: [],
  differences: true,
});

const reachOf = (items: readonly Item[]) =>
  items.filter(({ problem }) => ["unread", "harness-differences"].includes(ruleOf(problem.key) ?? ""));

// `ctxray fix` without --ai: the skills of .github/skills reach every harness of the run through links, and the
// check finds neither them unread nor anything new.
const AGENTS = ".agents/skills";
const CLAUDE = ".claude/skills";
const SKILLS = {
  ".github/skills/deploy/SKILL.md": skill("deploy", "Ships the service to staging when the user asks for a release."),
  ".github/skills/review/SKILL.md": skill("review", "Reads a pull request diff and lists bugs with file and line."),
};
const NESTED = {
  ".github/skills/deploy/SKILL.md": skill("deploy", "Ships the service to staging when the user asks for a release."),
  ".github/skills/team/triage/SKILL.md": skill("triage", "Sorts new issues by area and asks for missing steps."),
};
// A whole folder links as one, a folder with a skill a level deeper links skill by skill.
const whole = (roots: string[]) => roots.map((path) => [path, "../.github/skills"]);
const each = (roots: string[]) =>
  roots.flatMap((root) => [
    [`${root}/deploy`, "../../.github/skills/deploy"],
    [`${root}/triage`, "../../.github/skills/team/triage"],
  ]);
const rootsOf = (harnesses: readonly HarnessId[]) => [
  ...new Set(harnesses.map((id) => (id === "claude-code" ? CLAUDE : AGENTS))),
];
const RUNS: [string, readonly HarnessId[]][] = [
  ...DEFAULT_HARNESSES.map((id) => [id, [id]] as [string, HarnessId[]]),
  ["all five", DEFAULT_HARNESSES],
];
const CASES = RUNS.flatMap(
  ([name, harnesses]): [string, readonly HarnessId[], Record<string, string>, string[][]][] => [
    [name, harnesses, SKILLS, whole(rootsOf(harnesses))],
    [`${name}, a skill a folder deeper`, harnesses, NESTED, each(rootsOf(harnesses))],
  ],
);

test.each(CASES)(
  "%s: fix links the skills of .github/skills where the run looks",
  async (_, harnesses, files, links) => {
    const root = await repository(files);
    const copy = await copyForFix(await openProject(root), []);
    try {
      const check = async (dir: string) => checkProject(await openProject(dir), settings(harnesses));
      const attempt = await attemptFixes(copy, check, new Set());
      expect(attempt.baseline.map(({ harness, problem }) => `${harness} ${problem.key}`).sort()).toEqual(
        harnesses.map((id) => `${id} reach.copilotSkills`).sort(),
      );
      const made = attempt.edits.map((edit) => (edit.kind === "link" ? [edit.path, edit.target] : [edit.kind]));
      expect(made.sort()).toEqual(links.sort());
      expect(reachOf(attempt.after)).toEqual([]);
      expect(newFindings(attempt.baseline, attempt.after, attempt.edits)).toEqual([]);
    } finally {
      await copy.remove();
    }
  },
);
