import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import { openProject } from "../project.ts";
import { encodingOf, encodings } from "./encoding.ts";

const utf16 = (text: string, bom: boolean) =>
  new Uint8Array([
    ...(bom ? [0xff, 0xfe] : []),
    ...[...text].flatMap((char) => [char.charCodeAt(0) & 255, char.charCodeAt(0) >> 8]),
  ]);
const latin1 = (text: string) => new Uint8Array([...text].map((char) => char.charCodeAt(0) & 255));
const utf8 = (text: string) => new TextEncoder().encode(text);

test.each<[string, Uint8Array, string | undefined]>([
  ["ASCII", utf8("# Rules\n"), undefined],
  ["UTF-8 with Cyrillic and emoji", utf8("Правила 🚀\n"), undefined],
  ["UTF-8 with a byte order mark", new Uint8Array([0xef, 0xbb, 0xbf, ...utf8("# Rules\n")]), undefined],
  ["UTF-16 LE with a byte order mark", utf16("# Rules\n", true), "utf16 bom"],
  ["UTF-16 BE by its byte order mark", new Uint8Array([0xfe, 0xff, 0, 0x23]), "utf16 bom"],
  ["UTF-16 without a byte order mark", utf16("# Rules for the team\n", false), "utf16"],
  ["Latin-1", latin1("caf\xe9 au lait\n"), "invalid 3"],
  ["a cut multibyte character", new Uint8Array([0x61, 0xd0]), "invalid 1"],
  ["an overlong encoding", new Uint8Array([0xc0, 0xaf]), "invalid 0"],
  ["an empty file", new Uint8Array([]), undefined],
])("%s", (_, bytes, expected) => {
  const found = encodingOf(bytes);
  const shown =
    found === undefined
      ? undefined
      : found.kind === "utf16"
        ? `utf16${found.bom ? " bom" : ""}`
        : `invalid ${found.offset}`;
  expect(shown).toBe(expected);
});

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const findings = async (harness: HarnessId, files: Record<string, Uint8Array>) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-encoding-"));
  roots.push(root);
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  return (await encodings(project, await adapter.discover(project))).map(
    ({ key, path, line }) => `${key} ${path}${line ? `:${line}` : ""}`,
  );
};

test.each<[HarnessId, string, Uint8Array, string[]]>([
  ["claude-code", "CLAUDE.md", utf16("# Rules\n", true), ["lint.utf16 CLAUDE.md"]],
  ["codex", "AGENTS.md", utf16("# Rules\n", true), ["lint.utf16 AGENTS.md"]],
  ["gemini-cli", "GEMINI.md", utf16("# Rules for the team\n", false), ["lint.utf16 GEMINI.md"]],
  ["opencode", "AGENTS.md", utf16("# Rules\n", true), ["lint.utf16 AGENTS.md"]],
  ["cursor-cli", "AGENTS.md", utf16("# Rules\n", true), []],
  ["cursor-cli", "AGENTS.md", utf16("# Rules for the team\n", false), ["lint.utf16 AGENTS.md"]],
  [
    "cursor-cli",
    ".cursor/rules/a.mdc",
    latin1("---\nalwaysApply: true\n---\ncaf\xe9\n"),
    ["lint.notUtf8 .cursor/rules/a.mdc:4"],
  ],
  ["claude-code", ".mcp.json", latin1('{"mcpServers":{"a":{"command":"caf\xe9"}}}'), ["lint.notUtf8 .mcp.json:1"]],
  ["claude-code", "CLAUDE.md", utf8("# Правила\n"), []],
])("%s: %s", async (harness, path, bytes, expected) => {
  expect(await findings(harness, { [path]: bytes })).toEqual(expected);
});
