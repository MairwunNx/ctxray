// Builds ctxray's extension for Gemini CLI into a folder, which the release pushes to MairwunNx/ctxray-gemini.
// Gemini CLI installs an extension only from the root of a repository or of a release archive, so the extension
// lives in a repository of its own. Its sources sit in packaging/gemini, its skills come from the Claude Code plugin.
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { stamp } from "./assets.ts";

const ROOT = join(import.meta.dir, "../..");
const SOURCE = join(ROOT, "packaging/gemini");
const FILES = ["gemini-extension.json", "README.md", "commands/ctxray-test.toml"];

// The ctxray skill reads a Claude Code session, and ctxray-test is a command here.
export const GEMINI_SKILLS = ["write-tests"];

export const geminiExtension = async (out: string, version: string) => {
  for (const name of FILES) await stamp(join(SOURCE, name), join(out, name), version);
  await cp(join(ROOT, "LICENSE"), join(out, "LICENSE"));
  for (const skill of GEMINI_SKILLS) {
    await cp(join(ROOT, "packages/claude-plugin/skills", skill), join(out, "skills", skill), { recursive: true });
  }
};
