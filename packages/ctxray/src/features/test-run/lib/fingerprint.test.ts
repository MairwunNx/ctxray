import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Inventory, openProject } from "#entities/harness/index.ts";
import { createBackend } from "./backend.ts";
import { createCassettes } from "./cassettes.ts";
import { fingerprintOf } from "./fingerprint.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const FILES = {
  "CLAUDE.md": "See @docs/style.md\n",
  "docs/style.md": "Tabs.\n",
  ".claude/skills/setup/SKILL.md": "---\nname: setup\n---\nRead references/recipes.md\n",
  ".claude/skills/setup/references/recipes.md": "Recipe one.\n",
  ".claude/commands/ship.md": "Ship it.\n",
  ".mcp.json": "{}\n",
  "src/main.ts": "export {};\n",
};

const inventory: Inventory = {
  harness: "claude-code",
  instructions: [{ path: "CLAUDE.md", dir: "", kind: "memory", imports: ["docs/style.md"], text: "" }],
  skills: [{ name: "setup", path: ".claude/skills/setup/SKILL.md", dir: "", description: "", listed: true, body: "" }],
  commands: [{ name: "ship", path: ".claude/commands/ship.md", dir: "", description: "", body: "" }],
  mcp: [{ name: "db", path: ".mcp.json", enabled: true }],
  problems: [],
};

const projectWith = async (changes: Record<string, string> = {}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-fingerprint-")));
  roots.push(root);
  for (const [path, text] of Object.entries({ ...FILES, ...changes })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return openProject(root);
};

test("the fingerprint covers what the harness can load, a skill's whole folder too", async () => {
  const fingerprint = await fingerprintOf(await projectWith(), inventory);
  expect(Object.keys(fingerprint).sort()).toEqual([
    ".claude/commands/ship.md",
    ".claude/skills/setup/SKILL.md",
    ".claude/skills/setup/references/recipes.md",
    ".mcp.json",
    "CLAUDE.md",
    "docs/style.md",
  ]);
});

const tape = { file: "/x/setup.ctxray.ts", harness: "claude-code" as const, key: "setup › prompt0 #1" };

const replayOn = async (context: Record<string, string> | undefined) => {
  const cassettes = createCassettes();
  await cassettes.put(tape.file, tape.harness, tape.key, {
    version: "2.1.311",
    model: "claude-sonnet-5-5",
    entries: [],
    ...(context && { context }),
  });
  const backend = createBackend({
    kind: "replay",
    record: false,
    upstream: undefined,
    env: {},
    egress: async () => {
      throw new Error("no network on replay");
    },
    cassettes,
    spend: {} as never,
    clean: (text) => text,
  });
  return { backend, cassettes };
};

// A skill's text changed after the recording: the tape answers the old one, so it says so instead of passing.
test.each([
  ["nothing changed", {}, []],
  [
    "a reference of a skill changed",
    { ".claude/skills/setup/references/recipes.md": "Recipe two.\n" },
    [".claude/skills/setup/references/recipes.md"],
  ],
  ["an import changed", { "docs/style.md": "Spaces.\n" }, ["docs/style.md"]],
  ["a file the harness doesn't load changed", { "src/main.ts": "export const a = 1;\n" }, []],
] as const)("replay: %s", async (_, changes, stale) => {
  const recorded = await fingerprintOf(await projectWith(), inventory);
  const now = await fingerprintOf(await projectWith(changes), inventory);
  const { backend } = await replayOn(recorded);
  expect(await backend.stale(tape, now)).toEqual([...stale]);
});

test("a cassette older than fingerprints replays, and the run counts it", async () => {
  const { backend, cassettes } = await replayOn(undefined);
  expect(await backend.stale(tape, { "CLAUDE.md": "1" })).toEqual([]);
  expect(cassettes.unchecked()).toBe(1);
});
