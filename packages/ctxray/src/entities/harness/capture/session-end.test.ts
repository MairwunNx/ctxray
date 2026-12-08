import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openProject } from "../project.ts";
import { createCopy } from "./isolate.ts";
import type { CaptureAdapter } from "./model.ts";
import { ownsGroup } from "./process-group.ts";
import { startSession } from "./session.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

// A harness that never answers, shrugs off SIGTERM, and leaves a helper behind, as Cursor CLI did when its
// model went away: it writes the helper's pid where the test finds it.
const stuck = (pidFile: string): CaptureAdapter => ({
  binary: "sh",
  defaultModel: "none",
  sandboxesItself: true,
  version: async () => "1.0.0",
  launch: async () => ({
    command: ["sh", "-c", `trap '' TERM; sleep 600 & echo $! > ${pidFile}; wait`],
    env: { PATH: process.env["PATH"] ?? "" },
  }),
  call: () => {
    throw new Error("no calls");
  },
  mcpName: (server, tool) => `${server}__${tool}`,
  segment: () => [],
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test.skipIf(!ownsGroup)("a session ended at once kills the harness's group and removes its folder", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-stuck-")));
  roots.push(root);
  writeFileSync(join(root, "CLAUDE.md"), "Use bun.\n");
  const copy = await createCopy(await openProject(root), new Set());
  roots.push(dirname(copy.work));
  const pidFile = join(root, "helper.pid");
  const port = {
    baseUrl: "http://127.0.0.1:9",
    turn: () => new Promise<never>(() => {}),
    answer: () => {},
    finish: () => {},
    close: () => {},
  };
  const session = await startSession({
    adapter: stuck(pidFile),
    binary: "sh",
    copy,
    inventory: { harness: "claude-code", instructions: [], skills: [], commands: [], mcp: [], problems: [] },
    cwd: "",
    prompt: "hi",
    model: "none",
    env: { PATH: process.env["PATH"] ?? "" },
    mcp: { self: [], shimEnv: { env: {}, unset: [], patterns: [] } },
    port,
    remoteMcp: () => ({ url: "", close: () => {} }),
    timeout: 60_000,
  });
  while (!existsSync(pidFile)) await Bun.sleep(20);
  const helper = Number((await Bun.file(pidFile).text()).trim());
  const started = Date.now();
  await session.end(true);
  expect(Date.now() - started).toBeLessThan(10_000);
  expect(existsSync(session.dirs.root)).toBe(false);
  await Bun.sleep(100);
  expect(alive(helper)).toBe(false);
});
