import { copiesKeyOf, type StaticLoadout } from "#entities/harness/index.ts";
import type {
  CommandEntry,
  Exchange,
  HarnessId,
  LoadoutSnapshot,
  McpServer,
  McpTool,
  RuleEntry,
  SkillEntry,
  SystemSection,
} from "#shared/contract/index.ts";
import { attachContents, contentsOfLoadout } from "./contents.ts";
import { type EntryList, entryList } from "./loadout.ts";
import { attachSnapshot } from "./snapshot.ts";
import { type Tokens, tokensOf } from "./tokens.ts";

// What a harness really sent on one request (L4, L5), with lookups like the L3 view.
export type CapturedLoadout = {
  harness: HarnessId;
  version: string;
  model: string | undefined;
  system: EntryList<SystemSection & { name: string }>;
  rules: EntryList<RuleEntry>;
  skills: { listed: EntryList<SkillEntry>; loaded: EntryList<SkillEntry> };
  mcp: { servers: EntryList<McpServer>; tools: EntryList<McpTool> };
  commands: EntryList<CommandEntry>;
  duplicates: readonly { path: string; sameAs?: string | undefined }[];
  tokens: Tokens;
};

// What one request brought in on top of the one before. `expect(step.added).loads(…)` checks it.
export type Added = { rules: readonly string[]; skills: readonly string[] };

// One request of a session: its loadout, what it added to the one before, and what ctxray's L3 resolver
// predicts for the same cwd and files.
export type CapturedRequest = CapturedLoadout & {
  kind: "request";
  index: number;
  added: Added;
  predicted: StaticLoadout;
  raw: Exchange;
  snapshot: LoadoutSnapshot; // the loadout as the contract has it, for a diff between two runs
};
export type Step = CapturedRequest;

// Of the copies L3 marks `oneOf`, the harness lists one, and chance picks which. The snapshot keeps every copy
// under the names they give, so another pick matches it, and a path outside the copies still differs.
export const snapshotSkillOf = (
  skill: SkillEntry,
  predicted: StaticLoadout | undefined,
): [name: string, path: string | string[]] => {
  if (skill.builtin) return [skill.name, "builtin"];
  if (predicted === undefined) return [skill.name, skill.path];
  const keyOf = copiesKeyOf(predicted.harness);
  const copies = predicted.skills.listed.filter((one) => one.oneOf && keyOf(one) === keyOf(skill));
  if (!copies.some((one) => one.path === skill.path)) return [skill.name, skill.path];
  const names = [...new Set(copies.map((one) => one.name))].toSorted();
  return [names.join(" | "), copies.map((one) => one.path).toSorted()];
};

// Names only: tokens move with the date, the paths, and git status in the payload, the names don't.
const snapshotOfCapture = (loadout: LoadoutSnapshot, predicted?: StaticLoadout) => ({
  system: loadout.system.map((section) => section.id),
  rules: Object.fromEntries(loadout.rules.map(({ path, activation, reason }) => [path, { activation, reason }])),
  skills: Object.fromEntries(loadout.skills.listed.map((skill) => snapshotSkillOf(skill, predicted))),
  loaded: loadout.skills.loaded.map(({ name }) => name),
  mcp: Object.fromEntries(
    loadout.mcp.servers.map(({ name }) => [
      name,
      loadout.mcp.tools.filter((tool) => tool.server === name).map((tool) => tool.name),
    ]),
  ),
  commands: loadout.commands.map(({ name }) => name),
});

// ctxray's own plugin stays out of what a test sees, the way it stays out of the totals.
const notOwn = <T extends { own?: boolean | undefined }>(entries: readonly T[]) => entries.filter((one) => !one.own);

const withoutOwn = (loadout: LoadoutSnapshot): LoadoutSnapshot => ({
  ...loadout,
  skills: { listed: notOwn(loadout.skills.listed), loaded: notOwn(loadout.skills.loaded) },
  mcp: { servers: notOwn(loadout.mcp.servers), tools: notOwn(loadout.mcp.tools) },
  commands: notOwn(loadout.commands),
});

export const toCaptured = (full: LoadoutSnapshot): CapturedLoadout => {
  const loadout = withoutOwn(full);
  const view: CapturedLoadout = {
    harness: loadout.harness.name,
    version: loadout.harness.version,
    model: loadout.harness.model,
    system: entryList(
      loadout.system.map((section) => ({ ...section, name: section.id })),
      "system",
    ),
    rules: entryList(loadout.rules, "rules"),
    skills: {
      listed: entryList(loadout.skills.listed, "skills.listed"),
      loaded: entryList(loadout.skills.loaded, "skills.loaded"),
    },
    mcp: {
      servers: entryList(loadout.mcp.servers, "mcp.servers"),
      tools: entryList(
        loadout.mcp.tools.map((tool) => ({ ...tool, path: `${tool.server}/${tool.name}` })),
        "mcp.tools",
      ),
    },
    commands: entryList(loadout.commands, "commands"),
    duplicates: loadout.duplicates ?? [],
    tokens: tokensOf(
      {
        total: loadout.tokens.total,
        byComponent: loadout.tokens.byComponent,
        byMcpServer: loadout.tokens.byMcpServer,
        rules: loadout.rules,
        skills: loadout.skills,
        tools: loadout.mcp.tools,
      },
      { exact: loadout.tokens.exact, method: loadout.tokens.method, framing: loadout.tokens.framing },
    ),
  };
  attachContents(view, contentsOfLoadout(loadout));
  return attachSnapshot(view, snapshotOfCapture(loadout), captureVariant(loadout));
};

export const captureVariant = (loadout: LoadoutSnapshot) =>
  [loadout.harness.version, loadout.harness.model].filter(Boolean).join(" ");

// A step is its loadout too: the view's fields, its contents, and its snapshot, with what the step added.
export const toStep = (
  view: CapturedLoadout,
  extra: Omit<CapturedRequest, keyof CapturedLoadout>,
  added: {
    rules: readonly LoadoutSnapshot["rules"][number][];
    skills: readonly LoadoutSnapshot["skills"]["loaded"][number][];
  },
): CapturedRequest => {
  const step: CapturedRequest = { ...view, ...extra };
  const contents = contentsOfLoadout({
    rules: added.rules,
    skills: { listed: [], loaded: added.skills },
    mcp: { servers: [] },
  });
  attachContents(step.added, { ...contents, diff: true });
  attachContents(step, contentsOfLoadout(withoutOwn(extra.snapshot)));
  return attachSnapshot(
    step,
    snapshotOfCapture(withoutOwn(extra.snapshot), extra.predicted),
    captureVariant(extra.snapshot),
  );
};

export const isRequest = (value: unknown): value is CapturedRequest =>
  typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "request";
