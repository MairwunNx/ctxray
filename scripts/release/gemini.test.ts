import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GEMINI_SKILLS, geminiExtension } from "./gemini.ts";

let out = "";
const read = (path: string) => Bun.file(join(out, path)).text();

beforeAll(async () => {
  out = await mkdtemp(join(tmpdir(), "ctxray-gemini-"));
  await geminiExtension(out, "1.2.3");
});
afterAll(() => rm(out, { recursive: true, force: true }));

test("the manifest carries the release's version and a server that looks at Gemini CLI", async () => {
  const manifest = JSON.parse(await read("gemini-extension.json"));
  expect(manifest.name).toBe("ctxray");
  expect(manifest.version).toBe("1.2.3");
  expect(manifest.mcpServers).toEqual({ ctxray: { command: "ctxray", args: ["mcp", "--harness", "gemini-cli"] } });
});

test("/ctxray-test hands its flags to ctxray test", async () => {
  const command = Bun.TOML.parse(await read("commands/ctxray-test.toml")) as { description: string; prompt: string };
  expect(command.description).toBeTruthy();
  expect(command.prompt).toContain("`ctxray test {{args}}`");
});

test.each(GEMINI_SKILLS)("%s is the plugin's skill as it is", async (skill) => {
  const source = join(import.meta.dir, "../../packages/claude-plugin/skills", skill, "SKILL.md");
  expect(await read(`skills/${skill}/SKILL.md`)).toBe(await Bun.file(source).text());
});

test("every placeholder got the version", async () => {
  const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  for (const entry of files) {
    expect(await Bun.file(join(entry.parentPath, entry.name)).text()).not.toContain("__VERSION__");
  }
  expect(await read("README.md")).toContain("--ref v1.2.3");
});
