import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FixResult } from "#shared/contract/index.ts";
import { runIn } from "./cli.fixture.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-cli-fix-json-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const git = (...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
    cwd: root,
  });

// master has a hidden character in AGENTS.md line 2. The branch adds a line to CLAUDE.md with one too.
writeFileSync(join(root, "AGENTS.md"), "# Rules\nUse\u{200B} Kotlin.\n");
git("init", "-q", "-b", "master");
git("add", "-A");
git("commit", "-qm", "init");
git("switch", "-qc", "feature");
writeFileSync(join(root, "CLAUDE.md"), "# Claude\nRun\u{200B} tests.\n");
git("add", "-A");
git("commit", "-qm", "feature");

const json = async (...args: string[]) => {
  const { stdout } = await runIn(root, ["fix", "--dry-run", "--json", "--harness", "claude-code,codex", ...args]);
  return FixResult.parse(JSON.parse(stdout));
};

test("--json prints the FixResult contract with a suggestion per fixed block", async () => {
  const result = await json();
  expect(result.dryRun).toBe(true);
  expect(result.findings?.filter((finding) => finding.status === "fixed")).toHaveLength(2);
  expect(result.suggestions).toEqual(
    expect.arrayContaining([{ path: "AGENTS.md", startLine: 2, line: 2, replacement: "Use Kotlin.\n" }]),
  );
  expect(result.summary).toContain("hidden-text");
});

test("--base keeps the suggestions on the lines the review shows", async () => {
  const result = await json("--base", "master");
  expect(result.suggestions).toEqual([{ path: "CLAUDE.md", startLine: 2, line: 2, replacement: "Run tests.\n" }]);
  expect(result.unsuggested).toEqual(["AGENTS.md"]);
});
