import { expect, test } from "bun:test";
import { join } from "node:path";
import { VERSION } from "./package-info.ts";

// ctxray's plugin for Claude Code ships with the same version as the CLI.
const PLUGIN = join(import.meta.dir, "../../../claude-plugin");
const json = (path: string) => Bun.file(join(PLUGIN, path)).json();

// Codex reads .codex-plugin/plugin.json before .claude-plugin/plugin.json, so the plugin carries one manifest each.
test.each([".claude-plugin/plugin.json", ".codex-plugin/plugin.json"])("%s has the CLI's version", async (path) => {
  expect((await json(path)).version).toBe(VERSION);
});

test("both manifests name the same plugin, author, and links", async () => {
  const pick = ({ name, author, homepage, repository, license, keywords }: Record<string, unknown>) => ({
    name,
    author,
    homepage,
    repository,
    license,
    keywords,
  });
  const [claude, codex] = await Promise.all([json(".claude-plugin/plugin.json"), json(".codex-plugin/plugin.json")]);
  expect(pick(codex)).toEqual(pick(claude));
});

// /ctxray reads a Claude Code session: Codex gets every other skill, and the server picks Codex by its client.
test("Codex gets every skill but ctxray, and the server without --harness", async () => {
  const codex = await json(".codex-plugin/plugin.json");
  const skills = [...new Bun.Glob("*/SKILL.md").scanSync(join(PLUGIN, "skills"))].map((path) => path.split("/")[0]);
  const expected = skills.filter((name) => name !== "ctxray").map((name) => `./skills/${name}/`);
  expect([...codex.skills].sort()).toEqual(expected.sort());
  expect(codex.mcpServers).toBe("./.mcp.json");
  // hooks/hooks.json holds Claude Code's modules, and Codex reports it as a broken hooks config: no hooks there.
  expect(codex.hooks).toEqual({ hooks: {} });
  const policy = await Bun.file(join(PLUGIN, "skills/ctxray-test/agents/openai.yaml")).text();
  expect(policy).toContain("allow_implicit_invocation: false");
  expect((await json(".mcp.json")).mcpServers.ctxray).toEqual({ command: "ctxray", args: ["mcp"] });
});

const marketplace = () => Bun.file(join(import.meta.dir, "../../../../.claude-plugin/marketplace.json")).json();

test("the marketplace lists the plugin where it lives", async () => {
  const entry = (await marketplace()).plugins.find((one: { name: string }) => one.name === "ctxray");
  expect(entry.source).toBe("./packages/claude-plugin");
});

// A release builds with these tests, so the listing can't drift from the plugin and the CLI.
test("the marketplace and the plugin describe the same thing", async () => {
  const [listing, plugin] = await Promise.all([marketplace(), json(".claude-plugin/plugin.json")]);
  const entry = listing.plugins.find((one: { name: string }) => one.name === "ctxray");
  expect(entry.description).toBe(plugin.description);
  expect(listing.owner).toEqual(plugin.author);
});

test("the plugin links where the CLI does", async () => {
  const [plugin, cli] = await Promise.all([json(".claude-plugin/plugin.json"), json("../ctxray/package.json")]);
  expect(plugin.homepage).toBe(cli.homepage);
  expect(plugin.license).toBe(cli.license);
  expect(cli.repository.url).toBe(`git+${plugin.repository}.git`);
});

test("the Loadout band and pane come from one hooks module", async () => {
  expect((await json("hooks/hooks.json")).modules).toEqual(["./register.tsx"]);
});

test("the plugin runs no command hooks: /ctxray reads the session's transcript itself", async () => {
  expect((await json("hooks/hooks.json")).hooks).toBeUndefined();
});

test("/ctxray asks the CLI's hidden session command", async () => {
  const skill = await Bun.file(join(PLUGIN, "skills/ctxray/SKILL.md")).text();
  expect(skill).toContain("ctxray __session --id ${CLAUDE_SESSION_ID}");
});
