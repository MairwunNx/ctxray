import { join } from "node:path";
import {
  type CaptureAdapter,
  type Inventory,
  McpConfigFailure,
  type ProjectCopy,
  type Shell,
  startSession,
  type UserScope,
} from "#entities/harness/index.ts";
import { startEgressGuard, type startProxy } from "#entities/proxy/index.ts";
import type { Backend } from "./backend.ts";
import { AiFailure } from "./failure.ts";
import type { Prompt } from "./prompt.ts";

const both = (name: string, value: string) => ({ [name]: value, [name.toLowerCase()]: value });

export type RoundSetup = {
  adapter: CaptureAdapter;
  binary: string;
  model: string;
  provider: string | undefined;
  inventory: Inventory;
  backend: Backend;
  user: UserScope | undefined; // the run's own skills and MCP servers
  ownConfigOnly: boolean;
  mcp: {
    self: readonly string[];
    shimEnv: { env: Record<string, string>; unset: string[]; patterns: { source: string; flags: string }[] };
  };
  remoteMcp: Parameters<typeof startSession>[0]["remoteMcp"];
  path: string; // PATH for the harness
  shell: Shell; // where the user's variables an MCP entry names come from
  timeout: number;
  reportFile: string;
};

// `files`: what the harness changed, by path from the project root, and null for a file it deleted.
export type RoundRun = {
  files: Map<string, Uint8Array | null>;
  report: string;
  code: number | null;
  output: string;
};

// The mock model writes the cassette's files one turn at a time, then its report, then stops. A spent budget
// stops it early, as it stops a real model.
const drive = async (setup: RoundSetup, session: Awaited<ReturnType<typeof startSession>>, round: number) => {
  const { backend } = setup;
  if (backend.kind === "real") return;
  const step = backend.cassette.rounds[round];
  const writes = Object.entries({ ...step?.writes, ...(step?.report && { [setup.reportFile]: step.report }) });
  let position = 0;
  for (const [path, content] of writes) {
    await session.request(position);
    if (backend.meter.refuse()) break;
    await session.say(position++, { tool: "Write", input: { path, content } });
  }
  await session.say(position, { text: "done" });
};

// One round: the harness on a copy of the project with the prompt, until it stops by itself or runs out of time.
// Returns the files it changed, relative to the project root, and the report it wrote.
export const runRound = async (
  setup: RoundSetup,
  proxy: ReturnType<typeof startProxy>,
  copy: ProjectCopy,
  prompt: Prompt,
  round: number,
): Promise<RoundRun> => {
  const guard = await startEgressGuard();
  const turns = setup.backend.open();
  const prefix = proxy.open(turns.handler);
  const session = await startSession({
    adapter: setup.adapter,
    binary: setup.binary,
    copy,
    inventory: setup.inventory,
    cwd: "",
    prompt: prompt.prompt,
    system: prompt.system === "" ? undefined : prompt.system,
    ownConfigOnly: setup.ownConfigOnly,
    model: setup.model,
    provider: setup.provider,
    env: {
      PATH: setup.path,
      TERM: "dumb",
      LANG: "en_US.UTF-8",
      TZ: "UTC",
      ...both("HTTPS_PROXY", guard.url),
      ...both("HTTP_PROXY", guard.url),
      ...both("ALL_PROXY", guard.url),
      ...both("NO_PROXY", "127.0.0.1,localhost"),
    },
    mcp: setup.mcp,
    port: { ...turns, baseUrl: prefix.baseUrl, close: prefix.close },
    remoteMcp: setup.remoteMcp,
    timeout: setup.timeout,
    user: setup.user,
    shell: setup.shell,
  }).catch(async (error: unknown) => {
    prefix.close();
    await guard.stop();
    throw error instanceof McpConfigFailure ? new AiFailure(error.key, error.params) : error;
  });
  let timer: Timer | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), setup.timeout);
  });
  try {
    await Promise.race([drive(setup, session, round).then(() => session.exited()), session.exited(), timeout]);
    const files = new Map<string, Uint8Array | null>();
    for (const path of await session.changes()) {
      const file = Bun.file(join(session.dirs.work, path));
      files.set(path, (await file.exists()) ? await file.bytes() : null);
    }
    const report = await Bun.file(join(session.dirs.work, setup.reportFile))
      .text()
      .catch(() => "");
    const ended = await session.end();
    return { files, report, code: ended.code, output: ended.output };
  } finally {
    clearTimeout(timer);
    await guard.stop();
  }
};
