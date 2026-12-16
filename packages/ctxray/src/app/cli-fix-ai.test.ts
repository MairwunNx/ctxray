import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type ExitCode, FixResult } from "#shared/contract/index.ts";
import { runIn, SLOW } from "./cli.fixture.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const git = (root: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], {
    cwd: root,
  });

const KEY = "AKIAIOSFODNN7EXAMPLE";
const repository = (config: object, files: Record<string, string> = {}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-cli-fix-ai-")));
  roots.push(root);
  const all = {
    "CLAUDE.md": "# Rules\n\nRead [the guide](docs/guide.md).\n",
    ".claude/rules/keys.md": `Deploy with aws_access_key_id = ${KEY}\n`,
    "cassette.json": JSON.stringify({ rounds: [] }),
    "ctxray.config.json": JSON.stringify({ harnesses: { "claude-code": {} }, ...config }),
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
};

test(
  "--dry-run --ai shows the prompt, redacted, and a rough cost, and launches nothing",
  async () => {
    const root = repository({});
    const { code, stdout } = await runIn(root, ["fix", "--dry-run", "--json", "--ai-cassette", "cassette.json"]);
    const result = FixResult.parse(JSON.parse(stdout));
    expect(code).toBe(1); // the key is an error no fix takes
    expect(result.ai).toMatchObject({ harness: "claude-code", backend: "mock" });
    expect(result.ai?.prompt).toContain("## Findings (1)");
    expect(result.ai?.prompt).toContain("Lint-Rules#broken-link");
    expect(result.ai?.prompt).toContain("Don't change `.claude/rules/keys.md`: they hold a secret");
    expect(result.ai?.prompt).not.toContain(KEY);
    expect(result.ai?.estimate?.tokens[0]).toBeGreaterThan(0);
    expect(result.ai?.estimate?.budget).toEqual({ tokens: 1_000_000 });
    const link = result.findings?.find((finding) => finding.rule === "broken-link");
    expect(link).toMatchObject({ status: "left", reason: "Goes to the model with ctxray fix --ai" });
    expect(git(root, "status", "--porcelain").stdout.toString()).toBe("");
  },
  SLOW,
);

test.each<[string, object, string[], ExitCode, string]>([
  [
    "a cassette that doesn't exist",
    {},
    ["--ai-cassette", "missing.json"],
    4,
    "The cassette missing.json doesn't exist",
  ],
  [
    "a replaced prompt without its findings",
    { autofix: { prompt: { mode: "replace", text: "Fix it." } } },
    ["--ai-cassette", "cassette.json"],
    3,
    "needs {{findings}}",
  ],

  ["no network", { offline: true }, ["--ai"], 4, "--ai needs a model"],
])(
  "%s stops --ai before anything runs",
  async (_, config, args, exit, message) => {
    const root = repository(config);
    const { code, stdout } = await runIn(root, ["fix", "--dry-run", ...args]);
    expect(code).toBe(exit);
    expect(stdout).toContain(message);
    expect(stdout).not.toContain(KEY);
  },
  SLOW,
);

test(
  "an empty key variable stops --ai before a harness starts, and --dry-run needs no key",
  async () => {
    const root = repository({ autofix: { apiKeyEnv: "CORP_LLM_TOKEN" } });
    const dry = await runIn(root, ["fix", "--dry-run", "--ai"]);
    expect(dry.stdout).toContain("## Findings (1)");
    const run = await runIn(root, ["fix", "--ai"]);
    expect(run.code).toBe(3);
    expect(run.stdout).toContain("autofix.apiKeyEnv names CORP_LLM_TOKEN, and it's empty");
    expect(git(root, "status", "--porcelain").stdout.toString()).toBe("");
  },
  SLOW,
);
