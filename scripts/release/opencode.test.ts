import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConfigV1, ContextV2 } from "#packaging/opencode/plugin.ts";
import { OPENCODE_PACKAGE, OPENCODE_SKILLS, opencodePlugin } from "./opencode.ts";

type Built = typeof import("#packaging/opencode/plugin.ts");
let out = "";
let built: Built;
const read = (path: string) => Bun.file(join(out, path)).text();
const MCP = { type: "local", command: ["ctxray", "mcp", "--harness", "opencode"] };

beforeAll(async () => {
  // The plugin finds its skills by its own real path: /var is /private/var on macOS.
  out = await realpath(await mkdtemp(join(tmpdir(), "ctxray-opencode-")));
  await opencodePlugin(out, "1.2.3");
  built = await import(join(out, "index.js"));
});
afterAll(() => rm(out, { recursive: true, force: true }));

test("the package carries the release's version and links where the CLI does", async () => {
  const [manifest, cli] = await Promise.all([
    Bun.file(join(out, "package.json")).json(),
    Bun.file(join(import.meta.dir, "../../packages/ctxray/package.json")).json(),
  ]);
  expect(manifest).toMatchObject({ name: OPENCODE_PACKAGE, version: "1.2.3", type: "module", main: "./index.js" });
  expect(manifest.exports["."]).toBe("./index.js");
  expect(manifest.repository.url).toBe(cli.repository.url);
  expect(manifest.license).toBe(cli.license);
});

test.each(OPENCODE_SKILLS)("%s is the plugin's skill as it is", async (skill) => {
  const source = join(import.meta.dir, "../../packages/claude-plugin/skills", skill, "SKILL.md");
  expect(await read(`skills/${skill}/SKILL.md`)).toBe(await Bun.file(source).text());
});

test("every placeholder got the version", async () => {
  const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  for (const entry of files) {
    expect(await Bun.file(join(entry.parentPath, entry.name)).text()).not.toContain("__VERSION__");
  }
});

test("/ctxray-test asks for what skills/ctxray-test/SKILL.md asks", async () => {
  const skill = await Bun.file(
    join(import.meta.dir, "../../packages/claude-plugin/skills/ctxray-test/SKILL.md"),
  ).text();
  const ask = (text: string) => text.slice(text.indexOf("When every test passes")).trim();
  expect(ask(built.TEMPLATE)).toBe(ask(skill));
  expect(built.TEMPLATE).toContain("`ctxray test $ARGUMENTS`");
});

test("OpenCode 1.x: the config hook adds the server, the command, and the skills folder", async () => {
  const config: ConfigV1 = {
    mcp: { docs: { type: "remote", url: "https://example.com" } },
    skills: { paths: ["./mine"] },
  };
  await (await built.default.server()).config(config);
  expect(config.mcp).toEqual({ ctxray: MCP, docs: { type: "remote", url: "https://example.com" } });
  expect(config.command?.["ctxray-test"]).toEqual({ description: built.DESCRIPTION, template: built.TEMPLATE });
  expect(config.skills?.paths).toEqual(["./mine", join(out, "skills")]);
});

test("OpenCode 1.x: a server or command of the user's with the same name stays", async () => {
  const config: ConfigV1 = {
    mcp: { ctxray: { type: "local", command: ["mine"] } },
    command: { "ctxray-test": "mine" },
  };
  await (await built.default.server()).config(config);
  expect(config.mcp?.["ctxray"]).toEqual({ type: "local", command: ["mine"] });
  expect(config.command?.["ctxray-test"]).toBe("mine");
});

// A fake of OpenCode 2.x's domains: each transform runs its callback on a map.
const fakeContext = (taken: string[] = []) => {
  const mcp = new Map<string, unknown>(taken.map((name) => [name, "mine"]));
  const skills = new Map<string, { id: string; description?: string; content: string; path: string }>();
  const commands: Parameters<Parameters<ContextV2["command"]["transform"]>[0]>[0] extends { add: (c: infer C) => void }
    ? C[]
    : never = [];
  const prompts: unknown[] = [];
  const context: ContextV2 = {
    mcp: {
      transform: async (edit) => edit({ get: (name) => mcp.get(name), set: (name, config) => mcp.set(name, config) }),
    },
    skill: {
      transform: async (edit) =>
        edit({
          get: (id) => (taken.includes(id) ? "mine" : skills.get(id)),
          add: (skill) => skills.set(skill.id, skill),
        }),
    },
    command: { transform: async (edit) => edit({ add: (command) => commands.push(command) }) },
    session: { prompt: async (input) => prompts.push(input) },
  };
  return { context, mcp, skills, commands, prompts };
};

test("OpenCode 2.x: setup registers the server, the skills, and the command", async () => {
  const fake = fakeContext();
  await built.default.setup(fake.context);
  expect(fake.mcp.get("ctxray")).toEqual(MCP);
  const skill = fake.skills.get("write-tests");
  expect(skill?.path).toBe(join(out, "skills/write-tests/SKILL.md"));
  expect(skill?.description).toStartWith("Write or fix ctxray tests");
  expect(skill?.content).toStartWith("\n# Writing ctxray tests");
  expect(fake.commands.map((command) => command.name)).toEqual(["ctxray-test"]);
});

test.each([
  ["--layer L1-L3", "Run `ctxray test --layer L1-L3` from"],
  ["  ", "Run `ctxray test` from"],
])("OpenCode 2.x: /ctxray-test %p sends the template with its flags", async (args, start) => {
  const fake = fakeContext();
  await built.default.setup(fake.context);
  await fake.commands[0]?.execute({ sessionID: "s1", prompt: { text: args }, delivery: "queue" });
  expect(fake.prompts).toEqual([{ sessionID: "s1", delivery: "queue", text: expect.any(String) }]);
  expect((fake.prompts[0] as { text: string }).text).toStartWith(start);
});

test("OpenCode 2.x: a server or skill of the user's with the same name stays", async () => {
  const fake = fakeContext(["ctxray", "write-tests"]);
  await built.default.setup(fake.context);
  expect(fake.mcp.get("ctxray")).toBe("mine");
  expect(fake.skills.size).toBe(0);
});
