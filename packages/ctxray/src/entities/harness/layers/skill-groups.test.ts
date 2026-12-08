import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type LintConfig as Lint, LintConfig } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { applyLintConfig } from "./lint-config.ts";
import { checkReach } from "./reach.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const skill = (name: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\nBody\n`;

// Capsa's layout: Claude Code gets the capsa skills from a plugin, the other harnesses from .agents/skills.
// Claude Code reads no .agents/skills, so it hears of three skills it lacks, two of them on purpose.
const FILES = {
  ".agents/skills/capsa/SKILL.md": skill("capsa"),
  ".agents/skills/capsa-new/SKILL.md": skill("capsa-new"),
  ".agents/skills/deploy/SKILL.md": skill("deploy"),
};

const differences = async (lint: Lint) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-skill-groups-")));
  roots.push(root);
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const project = await openProject(root);
  const discover = async (id: "claude-code" | "codex") => {
    const inventory = await STATIC_ADAPTERS[id]?.discover(project);
    if (!inventory) throw new Error(id);
    return inventory;
  };
  const inventories = { "claude-code": await discover("claude-code"), codex: await discover("codex") };
  const found = (await checkReach(project, inventories))["claude-code"] ?? [];
  const kept = await applyLintConfig(found, project, LintConfig.parse(lint), "claude-code");
  return kept.map((item) => `${item.path} ${item.params["count"]}`);
};

const off = { "harness-differences": "off" } as const;

test.each<[string, Lint, string[]]>([
  ["no config", {}, [".agents/skills 3"]],
  [
    "an override for the capsa skills",
    { overrides: [{ include: [".agents/skills/capsa*/**"], harnesses: ["claude-code"], rules: off }] },
    [".agents/skills 1"],
  ],
  ["an override for every skill there", { overrides: [{ include: [".agents/skills/**"], rules: off }] }, []],
  ["the capsa skills ignored", { ignore: [".agents/skills/capsa*/**"] }, [".agents/skills 1"]],
  [
    "an override for another harness",
    { overrides: [{ include: [".agents/skills/**"], harnesses: ["codex"], rules: off }] },
    [".agents/skills 3"],
  ],
])("a grouped skills finding, %s", async (_, lint, expected) => {
  expect(await differences(lint)).toEqual(expected);
});
