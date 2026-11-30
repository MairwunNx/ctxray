import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { cassette, contextFor, git, meterAfter, project } from "./ai.fixture.ts";
import { runRounds } from "./rounds.ts";

// The instruction file each harness reads at the root, a link in it that leads nowhere, and the file it meant.
const HARNESSES: [HarnessId, string][] = [
  ["claude-code", "CLAUDE.md"],
  ["codex", "AGENTS.md"],
  ["gemini-cli", "GEMINI.md"],
  ["opencode", "AGENTS.md"],
  ["cursor-cli", "AGENTS.md"],
];
const BROKEN = "# Rules\r\n\r\nRead [the guide](docs/guide.md) before a release.\r\n";
const FIXED = "# Rules\r\n\r\nRead [the guide](docs/guide-v2.md) before a release.\r\n";
const filesFor = (file: string) => ({ [file]: BROKEN, "docs/guide-v2.md": "# Guide\n", "src/app.ts": "export {};\n" });
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const changed = (root: string, since: string) =>
  git(root, "diff", "--name-only", since).stdout.toString().trim() +
  git(root, "status", "--porcelain").stdout.toString();

test.each(HARNESSES)(
  "%s: the fix stays, CRLF and all, and nothing outside the paths changes",
  async (harness, file) => {
    const work = project(filesFor(file));
    const model = cassette([
      {
        writes: { [file]: FIXED, "src/app.ts": "export const changed = 1;\n", "docs/guide-v2.md": null },
        report: "FIXED F1: pointed the link at docs/guide-v2.md\n",
      },
    ]);
    const result = await runRounds(contextFor(work, harness, model.run));
    expect(read(work, file)).toBe(FIXED);
    expect(read(work, "src/app.ts")).toBe("export {};\n");
    expect(read(work, "docs/guide-v2.md")).toBe("# Guide\n");
    expect(result.stopped).toBe("done");
    expect(result.rounds).toBe(1);
    expect(model.prompts[0]?.prompt).toContain(`### ${file}`);
    expect(model.prompts[0]?.prompt).toContain("Lint-Rules#broken-link");
    // A second run finds nothing for the model, launches nothing, and changes nothing.
    const again = cassette([{ writes: { [file]: BROKEN } }]);
    const second = await runRounds(contextFor(work, harness, again.run));
    expect(again.prompts).toHaveLength(0);
    expect(second.stopped).toBe("done");
    expect(changed(work, second.start)).toBe("");
  },
);

test.each(HARNESSES)(
  "%s: a change that brings a new finding goes back, and the model hears why",
  async (harness, file) => {
    const work = project(filesFor(file));
    const worse = `${FIXED}Notes live in [my notes](/Users/me/notes.md).\r\n`;
    const model = cassette([{ writes: { [file]: worse } }, { writes: { [file]: FIXED } }]);
    const result = await runRounds(contextFor(work, harness, model.run));
    expect(model.prompts[1]?.prompt).toContain(`Reverted the change to ${file}: it brought absolute-path`);
    expect(read(work, file)).toBe(FIXED);
    expect(result.rounds).toBe(2);
  },
);

test("a path with backslashes, as a harness on Windows may name it, is the same file", async () => {
  const work = project({ ".claude/skills/deploy/SKILL.md": "---\nname: deploy\ndescription: Deploy it.\n---\nGo.\n" });
  const better = "---\nname: deploy\ndescription: Use when the user asks to deploy the app to staging.\n---\nGo.\n";
  const model = cassette([{ writes: { ".claude\\skills\\deploy\\SKILL.md": better } }]);
  await runRounds(contextFor(work, "claude-code", model.run));
  expect(read(work, ".claude/skills/deploy/SKILL.md")).toBe(better);
});

test("a change that fixes nothing goes back", async () => {
  const skill = "---\nname: deploy\ndescription: Use when the user asks to deploy the app to staging.\n---\nGo.\n";
  const work = project({ ...filesFor("CLAUDE.md"), ".claude/skills/deploy/SKILL.md": skill });
  const idle = skill.replace("Go.", "Go now.");
  const model = cassette([{ writes: { "CLAUDE.md": FIXED, ".claude/skills/deploy/SKILL.md": idle } }]);
  await runRounds(contextFor(work, "claude-code", model.run));
  expect(read(work, "CLAUDE.md")).toBe(FIXED);
  expect(read(work, ".claude/skills/deploy/SKILL.md")).toBe(skill);
});

test("the budget stops the rounds, and what's left says so", async () => {
  const work = project(filesFor("CLAUDE.md"));
  const model = cassette([
    { writes: { "CLAUDE.md": BROKEN.replace("# Rules", "# Our rules") } },
    { writes: { "CLAUDE.md": FIXED } },
  ]);
  const result = await runRounds(
    contextFor(work, "claude-code", model.run, { maxRounds: 3 }, meterAfter(model.prompts, 1)),
  );
  expect(result.stopped).toBe("budget");
  expect(model.prompts).toHaveLength(1);
  expect(read(work, "CLAUDE.md")).toBe(BROKEN);
});

test("a model's LEFT comes back as its reason", async () => {
  const work = project(filesFor("CLAUDE.md"));
  const model = cassette([
    { writes: { "CLAUDE.md": BROKEN.replace("# Rules", "# Our rules") }, report: "LEFT F1: no guide fits\n" },
  ]);
  const result = await runRounds(contextFor(work, "claude-code", model.run, { maxRounds: 1 }));
  expect([...result.left.values()]).toEqual([{ key: "said", text: "no guide fits" }]);
});
