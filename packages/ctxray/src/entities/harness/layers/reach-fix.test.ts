import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MessageKey } from "#shared/i18n/index.ts";
import { applyEdits } from "../fix/apply.ts";
import { bytesOf, type Case, checkCases, p } from "../fix/fix.fixture.ts";
import { planFixes } from "../fix/plan.ts";
import { type Problem, problem } from "../inventory.ts";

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
    "Gemini CLI gets AGENTS.md as GEMINI.md when CLAUDE.md is there too",
    { "CLAUDE.md": "x\n", "AGENTS.md": "y\n" },
    differs("CLAUDE.md", "Gemini CLI"),
    { "GEMINI.md": "y\n" },
  ],
  [
    "Gemini CLI gets AGENTS.md alone as GEMINI.md",
    { "AGENTS.md": "y\n" },
    differs("AGENTS.md", "Gemini CLI"),
    { "GEMINI.md": "y\n" },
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
    "a skill a folder deeper links by its own name, one level down where Gemini CLI looks",
    { ".claude/skills/g/x/SKILL.md": "x\n" },
    skills(".claude/skills", "Gemini CLI", [".claude/skills/g/x/SKILL.md"]),
    { ".agents/skills/x/SKILL.md": "x\n" },
  ],
  [
    "Claude Code gets a skill too deep for it one level down in its own folder",
    { ".claude/skills/g/h/x/SKILL.md": "x\n" },
    {
      ...problem("reach.tooDeepSkills", "error", ".claude/skills", {
        harness: "Claude Code",
        root: ".claude/skills",
        count: 1,
      }),
      members: [".claude/skills/g/h/x/SKILL.md"],
    },
    { ".claude/skills/x/SKILL.md": "x\n" },
  ],
  [
    "skills two and three folders deeper link the same way",
    { ".claude/skills/g/x/SKILL.md": "x\n", ".claude/skills/g/h/y/SKILL.md": "y\n" },
    skills(".claude/skills", "Gemini CLI", [".claude/skills/g/x/SKILL.md", ".claude/skills/g/h/y/SKILL.md"]),
    { ".agents/skills/x/SKILL.md": "x\n", ".agents/skills/y/SKILL.md": "y\n" },
  ],
];

checkCases(CASES);

const C = ".cursor/skills/c/SKILL.md";
const G = ".gemini/skills/g/SKILL.md";

// Two folders' skills for one harness in one plan: the first gets the whole folder as a link, and the second
// can't put its links behind that one, or they would land in .cursor/skills. A link already on disk counts too.
type LinkCase = [string, Record<string, string>, string[], Problem[], string[], MessageKey | undefined];
const LINK_CASES: LinkCase[] = [
  [
    "a link the plan made",
    { [C]: "c\n", [G]: "g\n" },
    [],
    [skills(".cursor/skills", "Codex", [C]), skills(".gemini/skills", "Codex", [G])],
    [".agents/skills", ".codex/skills"],
    undefined,
  ],
  [
    "a link already there",
    { [A]: "a\n", ".agents/skills/a/SKILL.md": "a\n", [G]: "g\n" },
    [".agents/skills"],
    [skills(".gemini/skills", "Codex", [G])],
    [".codex/skills"],
    undefined,
  ],
  [
    "a link and no other folder",
    { [A]: "a\n", ".agents/skills/a/SKILL.md": "a\n", [C]: "c\n" },
    [".claude/skills"],
    [skills(".cursor/skills", "Claude Code", [C])],
    [],
    "fix.linkedFolder",
  ],
];

test.each(LINK_CASES)("no link lands behind another: %s", (_, files, links, findings, paths, skip) => {
  const plan = planFixes(findings, Object.keys(files), bytesOf(files), links);
  expect(plan.edits.map((edit) => (edit.kind === "link" ? edit.path : ""))).toEqual(paths);
  expect([...plan.skipped.values()][0]?.skip).toBe(skip);
});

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
    // Windows stores the link with its own separator.
    expect((await readlink(join(root, ".agents/skills"))).replaceAll("\\", "/")).toBe("../.claude/skills");
    expect(await readFile(join(root, ".agents/skills/a/SKILL.md"), "utf8")).toBe("a\n");
    expect(await readFile(join(root, "GEMINI.md"), "utf8")).toBe("x\n");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
