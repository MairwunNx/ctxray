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
const CASES: [string, readonly HarnessId[], string[]][] = [
  ...DEFAULT_HARNESSES.map((id): [string, HarnessId[], string[]] => [
    id,
    [id],
    [id === "claude-code" ? CLAUDE : AGENTS],
  ]),
  ["all five", DEFAULT_HARNESSES, [AGENTS, CLAUDE]],
];

test.each(CASES)("%s: fix links the skills of .github/skills where the run looks", async (_, harnesses, links) => {
  const root = await repository({
    ".github/skills/deploy/SKILL.md": skill("deploy", "Ships the service to staging when the user asks for a release."),
    ".github/skills/review/SKILL.md": skill("review", "Reads a pull request diff and lists bugs with file and line."),
  });
  const copy = await copyForFix(await openProject(root), []);
  try {
    const check = async (dir: string) => checkProject(await openProject(dir), settings(harnesses));
    const attempt = await attemptFixes(copy, check, new Set());
    expect(attempt.baseline.map(({ harness, problem }) => `${harness} ${problem.key}`).sort()).toEqual(
      harnesses.map((id) => `${id} reach.copilotSkills`).sort(),
    );
    expect(attempt.edits.map(({ origin: _, ...edit }) => edit)).toEqual(
      links.map((path) => ({ kind: "link", path, target: "../.github/skills" })),
    );
    expect(reachOf(attempt.after)).toEqual([]);
    expect(newFindings(attempt.baseline, attempt.after, attempt.edits)).toEqual([]);
  } finally {
    await copy.remove();
  }
});
