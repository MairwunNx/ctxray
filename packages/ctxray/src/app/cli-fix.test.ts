import { afterAll, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { runIn, SLOW } from "./cli.fixture.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const git = (root: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
    cwd: root,
  });

// A committed repository, so moves go through git. README.md is no agent file: no fix may touch it.
const repository = (files: Record<string, string | Uint8Array>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-cli-fix-")));
  roots.push(root);
  for (const [path, content] of Object.entries({ ...files, "README.md": "Hello\u{200B} world\r\n" })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
};

const status = (root: string) => git(root, "status", "--porcelain").stdout.toString();
const read = (root: string, path: string) => readFileSync(join(root, path));
const bom = (text: string) => new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
const utf16 = (text: string) => new Uint8Array([0xff, 0xfe, ...[...text].flatMap((char) => [char.charCodeAt(0), 0])]);

// One finding a fix takes for each harness, and the file that holds the result.
const CASES: [HarnessId, string, Record<string, string | Uint8Array>, string, string][] = [
  [
    "claude-code",
    "rule-field",
    { ".claude/rules/kotlin.md": "---\r\npath: src/**\r\n---\r\nUse Kotlin.\r\n", "src/main.kt": "fun main() {}\n" },
    ".claude/rules/kotlin.md",
    "---\r\npaths: src/**\r\n---\r\nUse Kotlin.\r\n",
  ],
  [
    "codex",
    "byte-order-mark",
    {
      ".agents/skills/deploy/SKILL.md": bom(
        "---\nname: deploy\ndescription: Deploys the app to the staging servers\n---\nGo.\n",
      ),
    },
    ".agents/skills/deploy/SKILL.md",
    "---\nname: deploy\ndescription: Deploys the app to the staging servers\n---\nGo.\n",
  ],
  [
    "gemini-cli",
    "encoding",
    { "GEMINI.md": utf16("# Rules\r\nUse Kotlin.\r\n") },
    "GEMINI.md",
    "# Rules\r\nUse Kotlin.\r\n",
  ],
  ["opencode", "hidden-text", { "AGENTS.md": "Use\u{200B} Kotlin.\r\n" }, "AGENTS.md", "Use Kotlin.\r\n"],
  [
    "cursor-cli",
    "legacy-cursorrules",
    { ".cursorrules": "Use Kotlin.\r\n" },
    ".cursor/rules/cursorrules.mdc",
    "---\r\nalwaysApply: true\r\n---\r\nUse Kotlin.\r\n",
  ],
];

test.each(CASES)(
  "%s: fix takes %s, and a second run changes nothing",
  async (harness, rule, files, path, fixed) => {
    const root = repository(files);
    const fix = (...args: string[]) => runIn(root, ["fix", "--harness", harness, ...args]);
    const dry = await fix("--dry-run");
    expect(dry.stdout).toContain("Would fix (1)");
    expect(dry.stdout).toContain(rule);
    expect(status(root)).toBe("");
    const first = await fix();
    expect(first.code).toBe(0);
    expect(first.stdout).toContain("Fixed (1)");
    expect(read(root, path).toString()).toBe(fixed);
    const after = status(root);
    const second = await fix();
    expect(second.stdout).not.toContain("Fixed");
    expect(status(root)).toBe(after);
    expect(read(root, "README.md").toString()).toBe("Hello\u{200B} world\r\n");
  },
  SLOW,
);

test(
  "a moved file keeps its history in git",
  async () => {
    const root = repository({ "claude.md": "Use Kotlin.\n" });
    expect((await runIn(root, ["fix", "--harness", "claude-code"])).code).toBe(0);
    expect(git(root, "status", "--porcelain").stdout.toString()).toBe("R  claude.md -> CLAUDE.md\n");
  },
  SLOW,
);

test(
  "a fix that brings a new finding is taken back",
  async () => {
    // Renamed, the skill reaches Codex and differs from Claude Code's own `build`: a harness difference there
    // wasn't, and no link can mend it while the name is taken.
    const skill = "---\nname: build\ndescription: Builds the project with Gradle and reports what fails\n---\nGo.\n";
    const own = "---\nname: build\ndescription: Builds the project with Maven and reports what fails\n---\nRun.\n";
    const root = repository({ ".agents/skills/build/skill.md": skill, ".claude/skills/build/SKILL.md": own });
    const { code, stdout } = await runIn(root, ["fix", "--harness", "claude-code,codex"]);
    expect(code).toBe(1);
    expect(stdout).toContain("The fix would bring new findings to .agents/skills");
    expect(status(root)).toBe("");
  },
  SLOW,
);

test.skipIf(process.platform === "win32")(
  "a harness that misses the skills gets a link to them",
  async () => {
    const skill = "---\nname: build\ndescription: Builds the project with Gradle and reports what fails\n---\nGo.\n";
    const root = repository({ ".claude/skills/build/SKILL.md": skill, "CLAUDE.md": "Use Kotlin.\n" });
    expect((await runIn(root, ["fix", "--harness", "claude-code,codex,gemini-cli"])).code).toBe(0);
    expect(readlinkSync(join(root, ".agents/skills"))).toBe("../.claude/skills");
    expect(readlinkSync(join(root, "GEMINI.md"))).toBe("CLAUDE.md");
    expect(git(root, "status", "--porcelain").stdout.toString()).toBe(
      "A  .agents/skills\nA  AGENTS.md\nA  GEMINI.md\n",
    );
  },
  SLOW,
);

// Gemini CLI gets the rules through the link and breaks the budget Claude Code already broke: the link stays.
test.skipIf(process.platform === "win32")(
  "a link stays when the harness it reaches breaks a policy",
  async () => {
    const config = `export default { policies: [{ id: "tight", maxTokens: { rules: 1 } }] };\n`;
    const root = repository({ "CLAUDE.md": "Use Kotlin.\n", "ctxray.config.ts": config });
    const { stdout } = await runIn(root, ["fix", "--harness", "claude-code,gemini-cli"]);
    expect(readlinkSync(join(root, "GEMINI.md"))).toBe("CLAUDE.md");
    expect(stdout).toContain("Gemini CLI reads what the other harnesses read and breaks policy “tight”");
    expect(stdout).not.toContain("new findings");
  },
  SLOW,
);

test.skipIf(process.platform === "win32")(
  "a hook script gets its execute bit and nothing else",
  async () => {
    const hooks = {
      hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "./scripts/fmt.sh" }] }] },
    };
    const root = repository({ ".claude/settings.json": JSON.stringify(hooks), "scripts/fmt.sh": "echo\n" });
    chmodSync(join(root, "scripts/fmt.sh"), 0o644);
    expect((await runIn(root, ["fix", "--harness", "claude-code"])).code).toBe(0);
    expect(statSync(join(root, "scripts/fmt.sh")).mode & 0o777).toBe(0o755);
    expect(read(root, "scripts/fmt.sh").toString()).toBe("echo\n");
  },
  SLOW,
);

test.each([
  ["en", "Not fixable automatically", "Nothing to fix"],
  ["ru", "Автоматически не исправить", "Исправлять нечего"],
])(
  "speaks %s",
  async (lang, manual, nothing) => {
    const root = repository({ "AGENTS.md": "" });
    expect((await runIn(root, ["fix", "--harness", "codex", "--lang", lang])).stdout).toContain(manual);
    const clean = repository({ "AGENTS.md": "Use Kotlin.\n" });
    expect((await runIn(clean, ["fix", "--harness", "codex", "--lang", lang])).stdout).toContain(nothing);
  },
  SLOW,
);
