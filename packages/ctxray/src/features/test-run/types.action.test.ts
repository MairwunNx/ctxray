import { afterAll, expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "#entities/user-config/index.ts";
import { renderTypes } from "./lib/project-types.ts";
import { PAYMENTS } from "./lib/scope.fixture.ts";
import { createTypesAction } from "./types.action.ts";

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

const project = async () => {
  const dir = await mkdtemp(join(tmpdir(), "ctxray-types-"));
  dirs.push(dir);
  await cp(PAYMENTS, dir, { recursive: true });
  await Bun.$`git init -q`.cwd(dir);
  return dir;
};

test("renders each list as a union, one name a line, and never for none", () => {
  expect(renderTypes({ rules: ["b.md", "a.md", "a.md"], skills: [], mcp: ["jira"] })).toContain(
    'rules:\n      | "a.md"\n      | "b.md";\n    skills: never;\n    mcp:\n      | "jira";',
  );
});

// A new skill goes where each harness looks for it.
test.each<[string, string[], string]>([
  ["claude-code", ["refunds", "payouts", "github", ".claude/rules/payments.md"], ".claude/skills/new-one"],
  ["codex", ["android-build", "AGENTS.md", "sentry"], "app/.agents/skills/new-one"],
])("writes the names %s knows, then finds the file up to date", async (harness, names, folder) => {
  const dir = await project();
  const config = { ...DEFAULT_CONFIG, harnesses: { [harness]: {} } };
  const types = createTypesAction(config, dir);
  const written = await types({ check: false });
  expect(written.state).toBe("written");
  const text = await Bun.file(join(dir, "ctxray-env.d.ts")).text();
  for (const name of names) expect(text).toContain(JSON.stringify(name));
  expect((await types({ check: true })).state).toBe("fresh");
  await Bun.write(join(dir, folder, "SKILL.md"), "---\nname: new-one\ndescription: A new skill for tests\n---\n");
  await Bun.$`git add -A`.cwd(dir);
  expect((await types({ check: true })).state).toBe("stale");
});
