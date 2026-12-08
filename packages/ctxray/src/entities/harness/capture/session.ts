import { readdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Exchange, Step } from "#shared/contract/index.ts";
import { readShimLog, type ServerRecord } from "#shared/mcp-shim/index.ts";
import type { Inventory } from "../inventory.ts";
import { isolate, type ProjectCopy, type RunDirs, settleCopy } from "./isolate.ts";
import { type McpRouting, type RemoteMcp, routeMcp } from "./mcp.ts";
import type { CaptureAdapter, Intent } from "./model.ts";
import { ownsGroup, watchGroup } from "./process-group.ts";
import { sandboxed } from "./sandbox.ts";
import { changedSince, stampTree } from "./tree-stamps.ts";
import type { UserScope } from "./user-scope.ts";

// The mock model a session talks to, as the proxy provides it.
export type ModelPort = {
  baseUrl: string;
  turn: (position: number) => Promise<Exchange>;
  answer: (position: number, step: Step) => void;
  finish: (step: Step) => void;
  close: () => void;
};

export type SessionOptions = {
  adapter: CaptureAdapter;
  binary: string;
  copy: ProjectCopy; // the committed project copy from createCopy(), cloned for this session
  inventory: Inventory;
  cwd: string;
  prompt: string;
  model: string;
  provider?: string | undefined;
  env: Record<string, string>; // isolation, without HOME and TMPDIR: the session adds its own
  mcp: McpRouting; // how to run ctxray itself for the shim, and the server's environment
  port: ModelPort;
  remoteMcp: RemoteMcp;
  timeout: number; // milliseconds a harness may take for one turn
  user?: UserScope | undefined; // `userScope: "inherit"`, or the run's own scope
  system?: string | undefined; // `ctxray fix --ai`: instructions on top of the harness's system prompt
  ownConfigOnly?: boolean | undefined; // `ctxray fix --ai`: the project's MCP servers and hooks stay out
  onDirs?: (dirs: RunDirs) => void; // the session's folders, before the harness starts
};

export class HarnessExit extends Error {
  readonly code: number | null;
  readonly output: string;
  constructor(code: number | null, output: string) {
    super(`harness exited with ${code}`);
    this.code = code;
    this.output = output;
  }
}

export type SessionResult = { servers: Record<string, ServerRecord>; output: string; code: number | null };

export type HarnessSession = {
  dirs: RunDirs;
  version: string;
  aliases: ProjectCopy["aliases"];
  request: (position: number) => Promise<Exchange>; // waits for the turn, fails when the harness gives up
  servers: () => Promise<Record<string, ServerRecord>>; // what each MCP server told the harness so far
  events: () => readonly unknown[]; // the harness's own JSON events so far
  say: (position: number, intent: Intent | Step) => Promise<void>;
  exited: () => Promise<number | null>; // the harness ended by itself: a real model told it to stop
  changes: () => Promise<string[]>; // files the agent changed in its copy, relative to the project root
  // `now`: after a timeout the harness gets no grace, its whole group goes at once.
  end: (now?: boolean) => Promise<SessionResult>;
};

const tail = (text: string, lines = 20) => text.trim().split("\n").slice(-lines).join("\n");

// Launches the harness on an isolated copy of the project, pointed at the mock model.
export const startSession = async (options: SessionOptions): Promise<HarnessSession> => {
  const { adapter, port } = options;
  const dirs = await isolate(options.copy);
  options.onDirs?.(dirs);
  // XDG folders under the run's HOME too: a harness that reads them never sees the user's.
  const env = {
    ...options.env,
    PATH: `${dirs.bin}:${options.env["PATH"] ?? ""}`,
    HOME: dirs.home,
    TMPDIR: dirs.tmp,
    XDG_CONFIG_HOME: join(dirs.home, ".config"),
    XDG_CACHE_HOME: join(dirs.home, ".cache"),
    XDG_DATA_HOME: join(dirs.home, ".local", "share"),
    XDG_STATE_HOME: join(dirs.home, ".local", "state"),
  };
  const version = await adapter.version(options.binary, env);
  const { shim, remote, close: closeRemotes } = routeMcp(dirs, options.mcp, options.remoteMcp);
  const context = {
    dirs,
    cwd: options.cwd,
    prompt: options.prompt,
    model: options.model,
    provider: options.provider,
    baseUrl: port.baseUrl,
    env,
    shim,
    remote,
    user: options.user,
    system: options.system,
    ownConfigOnly: options.ownConfigOnly,
  };
  const launch = await adapter.launch(options.binary, context, options.inventory);
  await settleCopy(dirs);
  // What the agent changes is what differs from here: the copy as the harness found it.
  const before = await stampTree(dirs.work);
  const command =
    (launch.sandboxesItself ?? adapter.sandboxesItself) ? launch.command : sandboxed(launch.command, dirs.root);
  const child = Bun.spawn(command, {
    cwd: join(dirs.work, options.cwd),
    env: launch.env,
    // OpenCode takes the prompt on stdin: its argv quoting changes the text (ADR 0008).
    stdin: launch.stdin === undefined ? "ignore" : new Blob([launch.stdin]),
    stdout: "pipe",
    stderr: "pipe",
    detached: ownsGroup,
  });
  const endGroup = watchGroup(child);
  // Headless harnesses print JSON events, one per line: Claude Code's stream-json, Codex's --json.
  const lines: string[] = [];
  const events: unknown[] = [];
  const reading = (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of child.stdout) {
      rest += decoder.decode(chunk, { stream: true });
      for (let end = rest.indexOf("\n"); end !== -1; end = rest.indexOf("\n")) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 1);
        lines.push(line);
        try {
          events.push(JSON.parse(line));
        } catch {}
      }
    }
    if (rest !== "") lines.push(rest);
  })();
  const output = Promise.all([reading, new Response(child.stderr).text()]).then(
    ([, stderr]) => `${lines.join("\n")}\n${stderr}`,
  );
  // A helper the harness started outside its group, like Cursor CLI's workers, can hold the pipes open for half an
  // hour after the harness is gone. Once it exits, the pipes get two seconds more, then the output is what came.
  const drained = () => Promise.race([output, Bun.sleep(2000).then(() => `${lines.join("\n")}\n`)]);
  const exited = child.exited.then(async (code) => new HarnessExit(code, tail(await drained())));

  const request = async (position: number) => {
    let timer: Timer | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HarnessExit(null, "timeout")), options.timeout);
    });
    try {
      return await Promise.race([port.turn(position), exited.then((exit) => Promise.reject(exit)), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  const servers = async () => {
    const records: Record<string, ServerRecord> = {};
    for (const file of (await readdir(dirs.logs)).filter((name) => name.endsWith(".jsonl"))) {
      records[basename(file, ".jsonl")] = readShimLog(await readFile(join(dirs.logs, file), "utf8"));
    }
    return records;
  };

  return {
    dirs,
    version,
    aliases: options.copy.aliases,
    request,
    servers,
    events: () => events,
    say: async (position, said) => {
      const step = "tool" in said ? { call: adapter.call(said, dirs.work, await request(position)) } : said;
      port.answer(position, step);
    },
    exited: () => child.exited,
    changes: () => changedSince(dirs.work, before),
    end: async (now = false) => {
      // A harness whose model went away can retry for half an hour, and its folder holds a copy of the project:
      // the folder goes whatever happens on the way.
      try {
        port.finish({ text: "done" });
        if (now) endGroup();
        const stop = setTimeout(endGroup, options.timeout);
        const code = await child.exited;
        clearTimeout(stop);
        endGroup();
        port.close();
        closeRemotes();
        const records = await servers();
        const text = tail(await drained(), 40);
        return { servers: records, output: text, code };
      } finally {
        await rm(dirs.root, { recursive: true, force: true });
      }
    },
  };
};
