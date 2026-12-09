import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyEdits } from "../fix/apply.ts";
import { type Case, checkCases, p } from "../fix/fix.fixture.ts";
import { problem } from "../inventory.ts";

const differs = (path: string, harness: string) => p("reach.differsMany", path, { harness, by: ["Claude Code"] });
const skills = (root: string, harness: string, members: string[]) => ({
  ...problem("reach.differsManySkills", "warning", root, { harness, by: ["Claude Code"], count: members.length }),
  members,
});

const A = ".claude/skills/a/SKILL.md";
const B = ".claude/skills/b/SKILL.md";

// `harness-differences`: the harness that misses a file or skills gets a symlink under a name it reads.
const CASES: Case[] = [
  [
    "Gemini CLI gets CLAUDE.md as GEMINI.md",
    { "CLAUDE.md": "x\n" },
    differs("CLAUDE.md", "Gemini CLI"),
    { "GEMINI.md": "x\n" },
  ],
  [
    "a nested CLAUDE.md links beside itself",
    { "app/CLAUDE.md": "x\n" },
    differs("app/CLAUDE.md", "Gemini CLI"),
    { "app/GEMINI.md": "x\n" },
  ],
  [
    "an AGENTS.md with text of its own stays",
    { "CLAUDE.md": "x\n", "AGENTS.md": "y\n" },
    differs("CLAUDE.md", "Codex"),
    "fix.differsTaken",
  ],
  [
    "a rule of Claude Code's own format",
    { ".claude/rules/a.md": "x\n" },
    differs(".claude/rules/a.md", "Codex"),
    "fix.manual.decision",
  ],
  ["a harness ctxray doesn't know", { "CLAUDE.md": "x\n" }, differs("CLAUDE.md", "Aider"), "fix.manual.decision"],
  [
    "Codex gets the whole skills folder",
    { [A]: "a\n", [B]: "b\n" },
    skills(".claude/skills", "Codex", [A, B]),
    { ".agents/skills/a/SKILL.md": "a\n", ".agents/skills/b/SKILL.md": "b\n" },
  ],
  [
    "Claude Code gets .agents/skills",
    { ".agents/skills/a/SKILL.md": "a\n" },
    skills(".agents/skills", "Claude Code", [".agents/skills/a/SKILL.md"]),
    { ".claude/skills/a/SKILL.md": "a\n" },
  ],
  [
    "a skills folder of its own gets one link per skill",
    { [A]: "a\n", [B]: "b\n", ".agents/skills/c/SKILL.md": "c\n" },
    skills(".claude/skills", "Codex", [A, B]),
    { ".agents/skills/a/SKILL.md": "a\n", ".agents/skills/b/SKILL.md": "b\n", ".agents/skills/c/SKILL.md": "c\n" },
  ],
  [
    "only the missing skills of a folder link",
    { [A]: "a\n", [B]: "b\n" },
    skills(".claude/skills", "Gemini CLI", [A]),
    { ".agents/skills/a/SKILL.md": "a\n", ".agents/skills/b/SKILL.md": undefined },
  ],
  [
    "a skill a folder deeper Gemini CLI can't read anywhere",
    { ".claude/skills/g/x/SKILL.md": "x\n" },
    skills(".claude/skills", "Gemini CLI", [".claude/skills/g/x/SKILL.md"]),
    "fix.manual.decision",
  ],
];

checkCases(CASES);

test("a link lands on disk as a relative symlink", async () => {
  const root = await mkdtemp(join(tmpdir(), "ctxray-link-"));
  try {
    await mkdir(join(root, ".claude/skills/a"), { recursive: true });
    await writeFile(join(root, ".claude/skills/a/SKILL.md"), "a\n");
    await writeFile(join(root, "CLAUDE.md"), "x\n");
    await applyEdits(root, [
      { kind: "link", path: ".agents/skills", target: "../.claude/skills" },
      { kind: "link", path: "GEMINI.md", target: "CLAUDE.md" },
    ]);
    expect(await readlink(join(root, ".agents/skills"))).toBe("../.claude/skills");
    expect(await readFile(join(root, ".agents/skills/a/SKILL.md"), "utf8")).toBe("a\n");
    expect(await readFile(join(root, "GEMINI.md"), "utf8")).toBe("x\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
