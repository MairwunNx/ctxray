import { afterAll, expect, test } from "bun:test";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloneTree } from "./clone.ts";

const root = mkdtempSync(join(tmpdir(), "ctxray-clone-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("a clone holds the same files and links, with their modification times, and stays apart", async () => {
  const from = join(root, "from");
  mkdirSync(join(from, "src", "deep"), { recursive: true });
  writeFileSync(join(from, "CLAUDE.md"), "Use bun.\n");
  writeFileSync(join(from, "src", "deep", "Main.kt"), "fun main() {}\n");
  symlinkSync("CLAUDE.md", join(from, "AGENTS.md"));
  symlinkSync("src", join(from, "linked"), "dir");
  const old = new Date("2026-01-02T03:04:05Z");
  utimesSync(join(from, "src", "deep", "Main.kt"), old, old);

  await cloneTree(from, join(root, "to"));
  const to = join(root, "to");
  expect(readFileSync(join(to, "CLAUDE.md"), "utf8")).toBe("Use bun.\n");
  expect(readFileSync(join(to, "src", "deep", "Main.kt"), "utf8")).toBe("fun main() {}\n");
  expect(lstatSync(join(to, "AGENTS.md")).isSymbolicLink()).toBe(true);
  expect(readlinkSync(join(to, "AGENTS.md"))).toBe("CLAUDE.md");
  // A link to a folder still reads as the folder: Windows keeps the two kinds of links apart.
  expect(readFileSync(join(to, "linked", "deep", "Main.kt"), "utf8")).toBe("fun main() {}\n");
  expect(statSync(join(to, "src", "deep", "Main.kt")).mtimeMs).toBe(old.getTime());

  writeFileSync(join(to, "CLAUDE.md"), "Changed in the clone.\n");
  expect(readFileSync(join(from, "CLAUDE.md"), "utf8")).toBe("Use bun.\n");
});
