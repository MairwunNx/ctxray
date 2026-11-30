import type { HarnessId } from "#shared/contract/index.ts";
import type { Fixer } from "../fix/model.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import type { Project } from "../project.ts";
import { checkStarted, commandsIn, ownerOf, parseConfig, wordsOf } from "./script-files.ts";

const CLAUDE_SETTINGS = /(?:^|\/)\.claude\/settings(?:\.local)?\.json$/;

// The project files whose hooks run shell commands, read from each harness's build (2026-11-28). OpenCode hooks
// in through JS plugins, with no command to check.
const HOOK_FILES: Partial<Record<HarnessId, RegExp[]>> = {
  "claude-code": [CLAUDE_SETTINGS],
  "cursor-cli": [/(?:^|\/)\.cursor\/hooks\.json$/, CLAUDE_SETTINGS],
  "gemini-cli": [/(?:^|\/)\.gemini\/settings\.json$/],
  codex: [/(?:^|\/)\.codex\/(?:config\.toml|hooks\.json)$/],
};

// `hook-script`: a hook that starts a script of the project which is missing or not executable.
export const hookScripts = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const patterns = HOOK_FILES[inventory.harness] ?? [];
  const files = project.files.filter((path) => patterns.some((pattern) => pattern.test(path)));
  const texts = await project.readAll(files);
  const started = files.flatMap((file, index) =>
    commandsIn(parseConfig(file, texts[index] ?? "")["hooks"]).flatMap((entry) => {
      const words = wordsOf(entry);
      return words ? [{ file, words, base: ownerOf(file) }] : [];
    }),
  );
  return (await checkStarted(project, started)).map(({ file, line, script, state }) =>
    problem(
      state === "missing" ? "lint.hookMissing" : "lint.hookNotExecutable",
      state === "missing" ? "error" : "warning",
      file,
      { script },
      line,
    ),
  );
};

// `hook-script`: the execute bit on the script, the one thing a fix can't get wrong. A missing script needs you: only you know where it went.
export const fixHookScript: Fixer = {
  fix: ({ key, params }) =>
    key === "lint.hookNotExecutable"
      ? { edits: [{ kind: "chmod", path: String(params["script"]) }] }
      : { skip: "fix.missingScript" },
};
