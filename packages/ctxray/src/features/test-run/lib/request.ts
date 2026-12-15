import { join } from "node:path";
import {
  buildLoadout,
  type DeferredMcp,
  deferredMcpOf,
  type Segment,
  STATIC_ADAPTERS,
  sandboxRefusal,
} from "#entities/harness/index.ts";
import { exactSummary, type Piece } from "#entities/proxy/index.ts";
import type { Exchange, LoadoutSnapshot } from "#shared/contract/index.ts";
import type { OpenSession } from "./capture.ts";
import { type CapturedRequest, toCaptured, toStep } from "./captured.ts";
import { fail } from "./failure.ts";
import type { CellScope } from "./scope.ts";

export type RequestContext = {
  cwd: string;
  files: readonly string[]; // read so far: L3 predicts for them
  before: LoadoutSnapshot | undefined; // the request before, for what this one added
  revealed?: readonly Segment[]; // the deferred MCP schemas a probe made the harness send
};

// The provider's own count in place of the local one. A failure says why rather than pass an estimate off.
const withExact = async (
  loadout: LoadoutSnapshot,
  session: OpenSession,
  raw: Exchange,
  pieces: readonly Piece[],
  deferred: Readonly<Record<string, DeferredMcp>>,
): Promise<LoadoutSnapshot> => {
  const model = typeof raw.body["model"] === "string" ? raw.body["model"] : (session.model.split("/").at(-1) ?? "");
  const counter = session.exact;
  if (!counter) return loadout;
  const exact = await exactSummary(counter, raw.protocol, model, raw.body, pieces, {
    ...loadout.tokens,
    deferred,
  }).catch((error: unknown) =>
    fail("tokens.exactFailed", { protocol: raw.protocol, message: (error as Error).message }),
  );
  // Chat Completions has no count endpoint: its loadout keeps the local estimate, marked as one.
  if (!exact) return loadout;
  const { total, byComponent, byMcpServer, byMcpServerListed, framing, method } = exact;
  const listed = byMcpServerListed && { byMcpServerListed };
  return { ...loadout, tokens: { total, byComponent, byMcpServer, ...listed, exact: true, method, framing } };
};

// One request the harness sent, as a test sees it: what reached the model, what it added, what L3 predicts.
export const requestOf = async (
  scope: CellScope,
  session: OpenSession,
  raw: Exchange,
  { cwd, files, before, revealed }: RequestContext,
): Promise<CapturedRequest> => {
  // A sandbox that refused every command explains a skill that never loaded better than the check that misses it.
  const refusal = sandboxRefusal(raw.body);
  if (refusal && !scope.notes?.some((note) => note.key === "capture.sandboxRefused")) {
    scope.notes?.push({ key: "capture.sandboxRefused", params: { harness: scope.harness, message: refusal } });
  }
  const resolve = STATIC_ADAPTERS[scope.harness]?.resolve;
  const predicted = resolve
    ? resolve(scope.inventory, { cwd, files: [...files] })
    : fail("resolve.noAdapter", { harness: scope.harness });
  const segments = session.adapter.segment(raw, session.harness.dirs.work);
  const input = {
    harness: { name: scope.harness, version: session.harness.version, model: session.model },
    segments,
    inventory: scope.inventory,
    predicted,
    servers: await session.harness.servers(),
    work: session.harness.dirs.work,
    first: raw.position === 0,
    aliases: session.harness.aliases,
    mcpName: session.adapter.mcpName,
    ...(revealed && { revealed }),
  };
  const built = buildLoadout(input);
  const loadout = session.exact ? await withExact(built, session, raw, segments, deferredMcpOf(input)) : built;
  const hadRules = new Set(before?.rules.map((rule) => rule.path));
  const hadSkills = new Set(before?.skills.loaded.map((skill) => skill.name));
  const rules = loadout.rules.filter((rule) => !hadRules.has(rule.path));
  const skills = loadout.skills.loaded.filter((skill) => !hadSkills.has(skill.name) && !skill.own);
  const added = { rules: rules.map((rule) => rule.path), skills: skills.map((skill) => skill.name) };
  return toStep(
    toCaptured(loadout),
    { kind: "request", index: raw.position ?? 0, added, predicted, raw, snapshot: loadout },
    { rules, skills },
  );
};

const idsOf = (loadout: LoadoutSnapshot) => [
  ...loadout.rules.map((rule) => rule.path),
  ...loadout.skills.loaded.map((skill) => skill.name),
];

// The requests a session sent, kept for the report: its first, its largest, and what each turn brought in.
export const recordSession = (scope: CellScope, requests: readonly CapturedRequest[]) => {
  const sorted = requests.toSorted((a, b) => a.index - b.index);
  const [first] = sorted;
  if (!first) return;
  const peak = sorted.reduce((most, one) => (one.snapshot.tokens.total > most.snapshot.tokens.total ? one : most));
  const timeline = sorted.map((one, at) => {
    const before = new Set(at === 0 ? [] : idsOf((sorted[at - 1] as CapturedRequest).snapshot));
    return {
      turn: one.index,
      added: idsOf(one.snapshot).filter((id) => !before.has(id)),
      tokens: one.snapshot.tokens.total,
    };
  });
  scope.sessions.push({ start: first.snapshot, peak: peak.snapshot, timeline });
  for (const one of sorted) {
    for (const rule of one.snapshot.rules) scope.seen.add(join(scope.workspace.root, rule.path));
    for (const skill of one.snapshot.skills.loaded) scope.seen.add(join(scope.workspace.root, skill.path));
  }
};
