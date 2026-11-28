import { expect, test } from "bun:test";
import { scriptOf, shellWords } from "./scripts.ts";

test.each<[string, string[]]>([
  ["./hook.sh", ["./hook.sh"]],
  ['"$CLAUDE_PROJECT_DIR"/.claude/hooks/fmt.sh --fix', ["$CLAUDE_PROJECT_DIR/.claude/hooks/fmt.sh", "--fix"]],
  ["FOO=1 bash scripts/x.sh && echo done", ["bash", "scripts/x.sh"]],
  ["node 'tools/my server.js'", ["node", "tools/my server.js"]],
  ["jq . | tee out", ["jq", "."]],
])("shellWords(%j)", (command, words) => {
  expect(shellWords(command)).toEqual(words);
});

test.each<[string[], string, string | undefined, boolean | undefined]>([
  [["./hook.sh"], "", "hook.sh", true],
  [["scripts/lint.sh"], "", "scripts/lint.sh", true],
  [["$CLAUDE_PROJECT_DIR/.claude/hooks/fmt.sh"], "app", ".claude/hooks/fmt.sh", true],
  [["${GEMINI_PROJECT_DIR}/hooks/a.sh"], "", "hooks/a.sh", true],
  [["./run.sh"], "app", "app/run.sh", true],
  [["../tools/x.sh"], "app", "tools/x.sh", true],
  [["node", "tools/server.js"], "", "tools/server.js", false],
  [["python3", "-u", "server.py"], "", "server.py", false],
  [["bun", "run", "mcp/index.ts"], "", "mcp/index.ts", false],
  [["npx", "-y", "@acme/mcp"], "", undefined, undefined],
  [["prettier", "--write"], "", undefined, undefined],
  [["/usr/local/bin/hook"], "", undefined, undefined],
  [["~/bin/hook.sh"], "", undefined, undefined],
  [["$HOME/bin/hook.sh"], "", undefined, undefined],
  [["../outside.sh"], "", undefined, undefined],
  [["node", "--version"], "", undefined, undefined],
  [["scripts/*.sh"], "", undefined, undefined],
])("scriptOf(%j, %j)", (words, base, path, direct) => {
  const script = scriptOf(words, base);
  expect(script?.path).toBe(path);
  expect(script?.direct).toBe(direct);
});
