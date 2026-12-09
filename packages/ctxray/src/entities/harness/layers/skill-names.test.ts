import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { skillNames } from "./skill-names.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const SKILL = (description: string) => `---\nname: deploy\ndescription: ${description}\n---\nRun the deploy.\n`;
const WEB = "Use when deploying the web app to staging.";

type Mode = "symlink" | "same text" | "other text";

const duplicates = async (harness: HarnessId, first: string, second: string, mode: Mode) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-dup-"));
  roots.push(root);
  mkdirSync(join(root, first, "deploy"), { recursive: true });
  writeFileSync(join(root, first, "deploy/SKILL.md"), SKILL(WEB));
  mkdirSync(join(root, second), { recursive: true });
  if (mode === "symlink") symlinkSync(join(root, first, "deploy"), join(root, second, "deploy"));
  else {
    mkdirSync(join(root, second, "deploy"));
    writeFileSync(
      join(root, second, "deploy/SKILL.md"),
      SKILL(mode === "same text" ? WEB : "Use when deploying the api to production."),
    );
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  const found = await skillNames(project, await adapter.discover(project));
  return found
    .filter(({ key }) => key.startsWith("lint.duplicateSkill"))
    .map(({ key, path, params }) => `${key} ${path} ${params["other"]}`);
};

// The roots each harness reads together, so one name in both is one name to it.
const ROOTS: [HarnessId, string, string, string][] = [
  ["cursor-cli", ".agents/skills", ".claude/skills", "lint.duplicateSkillHidden .agents/skills/deploy/SKILL.md"],
  ["cursor-cli", ".cursor/skills", ".agents/skills", "lint.duplicateSkillHidden .agents/skills/deploy/SKILL.md"],
  ["opencode", ".agents/skills", ".claude/skills", "lint.duplicateSkillRandom"],
  ["opencode", ".agents/skills", ".opencode/skills", "lint.duplicateSkillRandom"],
  ["codex", ".agents/skills", ".codex/skills", "lint.duplicateSkillTwice"],
  ["gemini-cli", ".agents/skills", ".gemini/skills", "lint.duplicateSkillHidden .gemini/skills/deploy/SKILL.md"],
];

test.each(ROOTS)("%s: %s and %s with other text warn: %s", async (harness, first, second, finding) => {
  const found = await duplicates(harness, first, second, "other text");
  expect(found).toHaveLength(1);
  expect(found[0]).toStartWith(finding);
});

test.each(ROOTS)("%s: %s and %s with the same text stay quiet", async (harness, first, second) => {
  expect(await duplicates(harness, first, second, "same text")).toEqual([]);
});

// Windows needs extra rights for symlinks.
test.skipIf(process.platform === "win32").each(ROOTS)(
  "%s: %s linked into %s stays quiet",
  async (harness, first, second) => {
    expect(await duplicates(harness, first, second, "symlink")).toEqual([]);
  },
);
