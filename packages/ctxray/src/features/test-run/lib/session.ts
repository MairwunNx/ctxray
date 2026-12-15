import { CAPTURE_ADAPTERS, HarnessExit, type Segment } from "#entities/harness/index.ts";
import type { Exchange } from "#shared/contract/index.ts";
import type { Capture, OpenSession } from "./capture.ts";
import type { CapturedRequest } from "./captured.ts";
import { fail, tailOf } from "./failure.ts";
import { recordSession, requestOf } from "./request.ts";
import type { CellScope } from "./scope.ts";
import type { McpToolSubject, SkillSubject } from "./selectors.ts";

// A harness at work against the mock model. The test plays the model: each call answers the harness's
// latest request, and next() waits for the request that follows.
export type Session = {
  harness: string;
  first: () => Promise<CapturedRequest>; // the request the session starts with
  next: () => Promise<CapturedRequest>; // the request that follows the latest answer
  // What the model does next. ctxray turns each action into the tool the harness has for it.
  model: {
    read: (path: string) => Promise<void>; // a file, relative to the project root
    loadSkill: (skill: SkillSubject | string) => Promise<void>; // the skill tool, or a read of its SKILL.md
    callTool: (tool: McpToolSubject, input?: Record<string, unknown>) => Promise<void>; // an MCP server's tool
    runCommand: (command: string) => Promise<void>; // the harness's shell tool
    write: (path: string, content: string) => Promise<void>;
    say: (text: string) => Promise<void>;
    calls: (tool: string, input?: Record<string, unknown>) => Promise<void>; // any tool by the harness's own name
  };
  // The harness's own events: Claude Code's stream-json, Codex's --json. The session must have started.
  events: () => Promise<readonly unknown[]>;
  end: (now?: boolean) => Promise<void>; // `now`: the test ran out of time, the harness gets no grace
};

export type SessionRequest = { cwd?: string; prompt?: string };

const DEFAULT_PROMPT = "Wait for instructions.";
// Pages of a probe before ctxray settles for what it has: at about 12k tokens a page, far past any setup.
const MAX_PROBE_ROUNDS = 20;

// Opens the harness on first use, so a test that never touches its session launches nothing. `probe`: L4 asks a
// harness that holds MCP schemas back to send them after its first request. The answer moves the conversation
// on, so a session that goes on (L5) never asks.
export const createSession = (capture: Capture, scope: CellScope, request: SessionRequest = {}, probe = false) => {
  const cwd = request.cwd ?? "";
  let opened: Promise<OpenSession> | undefined;
  let position = 0;
  let ended = false;
  const files: string[] = [];
  const built = new Map<number, CapturedRequest>();
  const open = () => {
    opened ??= capture.open(scope, { cwd, prompt: request.prompt ?? DEFAULT_PROMPT });
    return opened;
  };

  const exited = (session: OpenSession, error: unknown): never => {
    if (!(error instanceof HarnessExit)) throw error;
    const output = { label: "capture.output" as const, value: tailOf(error.output) };
    return fail("capture.exited", { harness: scope.harness, code: String(error.code ?? "timeout") }, [
      output,
      { label: "capture.trace", value: session.trace },
    ]);
  };

  const build = async (index: number): Promise<CapturedRequest> => {
    const cached = built.get(index);
    if (cached) return cached;
    const session = await open();
    const raw: Exchange = await session.harness.request(index).catch((error) => exited(session, error));
    const before = index > 0 ? (await build(index - 1)).snapshot : undefined;
    const revealed = probe && index === 0 ? await reveal(session, raw) : [];
    const request = await requestOf(scope, session, raw, { cwd, files, before, revealed });
    built.set(index, request);
    return request;
  };

  const answer = async (said: Parameters<OpenSession["harness"]["say"]>[1]) => {
    if (ended) fail("capture.ended");
    const session = await open();
    await session.harness.say(position, said).catch((error) => exited(session, error));
    position++;
  };

  // A probe can take several answers, like Codex's pages of `ALL_TOOLS`: each looks at the latest request.
  const reveal = async (session: OpenSession, first: Exchange): Promise<Segment[]> => {
    const { probe } = session.adapter;
    let shown = first;
    for (let round = 0; round < MAX_PROBE_ROUNDS; round++) {
      const step = probe?.step(shown, await session.harness.servers());
      if (!step) break;
      await answer(step);
      shown = await session.harness.request(position).catch((error) => exited(session, error));
    }
    return shown === first ? [] : (probe?.found(shown, session.harness.dirs.work) ?? []);
  };

  const calls = async (tool: string, input: Record<string, unknown> = {}) => {
    await answer({ tool, input });
    if (tool === "Read" && typeof input["path"] === "string") files.push(input["path"]);
  };

  const session: Session = {
    harness: scope.harness,
    first: () => build(0),
    next: () => build(position),
    model: {
      read: (path) => calls("Read", { path }),
      loadSkill: (skill) => {
        const name = typeof skill === "string" ? skill : skill.name;
        // One skill in two folders: the copy under the session's cwd is the one the harness lists.
        const copies = scope.inventory.skills.filter((one) => one.name === name);
        const path = (copies.find((one) => cwd === "" || one.path.startsWith(`${cwd}/`)) ?? copies[0])?.path;
        return answer({ tool: "Skill", input: { name, ...(path && { path }) } });
      },
      callTool: (tool, input = {}) => {
        const adapter = CAPTURE_ADAPTERS[scope.harness] ?? fail("capture.noAdapter", { harness: scope.harness });
        const intent = adapter.mcpCall?.(tool.server, tool.name, input);
        return answer(intent ?? { tool: adapter.mcpName(tool.server, tool.name), input });
      },
      runCommand: (command) => answer({ tool: "Shell", input: { command } }),
      write: (path, content) => answer({ tool: "Write", input: { path, content } }),
      say: (text) => answer({ text }),
      calls,
    },
    events: async () => (await open()).harness.events(),
    end: async (now = false) => {
      if (ended || !opened) return;
      ended = true;
      const session = await opened;
      recordSession(scope, [...built.values()]);
      const result = await session.harness.end(now);
      const egress = session.egress().filter((host) => !session.adapter.probes?.includes(host));
      await session.close();
      if (egress.length > 0) {
        fail("capture.egress", { harness: scope.harness, hosts: [...new Set(egress)].join(", ") }, [
          { label: "capture.trace", value: session.trace },
        ]);
      }
      if (result.code !== 0 && result.code !== null) {
        fail("capture.exited", { harness: scope.harness, code: String(result.code) }, [
          { label: "capture.output", value: tailOf(result.output) },
          { label: "capture.trace", value: session.trace },
        ]);
      }
    },
  };
  return session;
};
