import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import { DEFAULT_HARNESSES, STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { checkReach } from "./reach.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const skill = (name: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\nBody\n`;

const project = (files: Record<string, string>, links: Record<string, string> = {}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-reach-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  for (const [path, target] of Object.entries(links)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    symlinkSync(target, join(root, path));
  }
  return root;
};

const reach = async (root: string, harnesses: HarnessId[] = ["claude-code", "codex"], differences = true) => {
  const opened = await openProject(root);
  const inventories = Object.fromEntries(
    await Promise.all(harnesses.map(async (id) => [id, await STATIC_ADAPTERS[id]?.discover(opened)])),
  );
  const found = await checkReach(opened, inventories, { differences });
  return harnesses
    .flatMap((id) => (found[id] ?? []).map((item) => `${id} ${item.severity} ${item.key} ${item.path}`))
    .sort();
};

test("what no harness reads is an error, what others read or harnesses get differently a warning", async () => {
  const root = project({
    "CLAUDE.md": "Use bun.\n",
    ".agents/skills/deploy/SKILL.md": skill("deploy"),
    ".agents/streams/team/skills/triage/SKILL.md": skill("triage"),
    ".agents/rules/style.md": "Short functions.\n",
    ".agents/README.md": "For people.\n",
    ".cursor/rules/web.mdc": "React.\n",
  });
  expect(await reach(root)).toEqual([
    "claude-code error reach.nowhere .agents/rules/style.md",
    "claude-code error reach.nowhereSkills .agents/streams/team/skills",
    "claude-code warning reach.differsSkills .agents/skills",
    "claude-code warning reach.otherHarness .cursor/rules/web.mdc",
    "codex error reach.nowhere .agents/rules/style.md",
    "codex error reach.nowhereSkills .agents/streams/team/skills",
    "codex warning reach.differs CLAUDE.md",
    "codex warning reach.otherHarness .cursor/rules/web.mdc",
  ]);
  expect((await reach(root, ["claude-code", "codex"], false)).filter((line) => line.includes("differs"))).toEqual([]);
});

test("the same text under another name, a symlink, an import, or a link reaches everyone", async () => {
  const root = project(
    {
      "AGENTS.md": "See [style](.agents/rules/style.md). Use bun.\n",
      "CLAUDE.md": "@AGENTS.md\n",
      "lib/CLAUDE.md": "Lib rules.\n",
      "lib/AGENTS.md": "Lib   rules.\n",
      ".agents/skills/deploy/SKILL.md": skill("deploy"),
      ".claude/skills/review/SKILL.md": skill("review"),
      ".agents/skills/review/SKILL.md": skill("review"),
      ".agents/rules/style.md": "Short functions.\n",
    },
    { ".claude/skills/deploy": "../../.agents/skills/deploy" },
  );
  expect(await reach(root)).toEqual([]);
});

test("a copy that says something else is a difference", async () => {
  const root = project({ "CLAUDE.md": "Use bun.\n", "AGENTS.md": "Use npm.\n" });
  expect(await reach(root)).toEqual([
    "claude-code warning reach.differs AGENTS.md",
    "codex warning reach.differs CLAUDE.md",
  ]);
});

test("a harness's own folder outside the run reads as that harness's", async () => {
  const root = project({ "AGENTS.md": "Hi.\n", ".opencode/agents/review.md": "Review.\n" });
  expect(await reach(root, ["codex"])).toEqual(["codex warning reach.otherHarness .opencode/agents/review.md"]);
});

test.each(DEFAULT_HARNESSES)("%s: skills in .github/skills are GitHub Copilot's, a folder deeper too", async (id) => {
  const root = project({
    ".github/skills/deploy/SKILL.md": skill("deploy"),
    ".github/skills/team/triage/SKILL.md": skill("triage"),
  });
  expect(await reach(root, [id])).toEqual([`${id} error reach.copilotSkills .github/skills`]);
});

// Claude Code and Gemini CLI look one folder deep into their skills folders: a skill deeper is a mistake there.
test.each<[HarnessId, string, string[]]>([
  ["claude-code", ".claude/skills/g/h/deploy/SKILL.md", ["claude-code error reach.tooDeepSkills .claude/skills"]],
  ["gemini-cli", ".agents/skills/g/deploy/SKILL.md", ["gemini-cli error reach.tooDeepSkills .agents/skills"]],
  ["gemini-cli", ".gemini/skills/g/deploy/SKILL.md", ["gemini-cli error reach.tooDeepSkills .gemini/skills"]],
  ["codex", ".agents/skills/g/deploy/SKILL.md", []],
  ["opencode", ".claude/skills/g/h/deploy/SKILL.md", []],
  ["codex", ".claude/skills/g/deploy/SKILL.md", ["codex warning reach.otherHarnessesSkills .claude/skills"]],
])("%s: %s", async (id, path, expected) => {
  expect(await reach(project({ [path]: skill("deploy") }), [id])).toEqual(expected);
});

test("a skill too deep for one harness is no difference between harnesses", async () => {
  const root = project({ ".claude/skills/g/deploy/SKILL.md": skill("deploy") });
  expect(await reach(root, ["claude-code", "opencode"])).toEqual([
    "claude-code error reach.tooDeepSkills .claude/skills",
  ]);
});

test.each([
  [
    "en",
    2,
    "Claude Code looks only one folder deep into .claude/skills, so it never sees the 2 skills here that sit deeper",
  ],
  ["ru", 1, "Claude Code смотрит в .claude/skills только на один уровень и не видит 1 скилл, который лежит глубже"],
  ["ru", 5, "Claude Code смотрит в .claude/skills только на один уровень и не видит 5 скиллов, которые лежат глубже"],
])("%s: the finding about a skill too deep, %d", (lang, count, text) => {
  const params = { count, harness: "Claude Code", root: ".claude/skills" };
  expect(createTranslator(lang)("reach.tooDeepSkills", params)).toBe(text);
});

test.each([
  ["en", 1, "1 skill here: GitHub Copilot reads this folder, but no harness of the run looks in it"],
  ["en", 3, "3 skills here: GitHub Copilot reads this folder, but no harness of the run looks in it"],
  ["ru", 1, "Здесь 1 скилл: эту папку читает GitHub Copilot, а ИИ-харнессы прогона в неё не смотрят"],
  ["ru", 3, "Здесь 3 скилла: эту папку читает GitHub Copilot, а ИИ-харнессы прогона в неё не смотрят"],
  ["ru", 5, "Здесь 5 скиллов: эту папку читает GitHub Copilot, а ИИ-харнессы прогона в неё не смотрят"],
])("%s: the finding about .github/skills, %d", (lang, count, text) => {
  expect(createTranslator(lang)("reach.copilotSkills", { count, harness: "Codex" })).toBe(text);
});
