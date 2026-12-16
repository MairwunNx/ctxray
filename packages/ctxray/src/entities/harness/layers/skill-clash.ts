import type { HarnessId } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import { isWithin } from "../project.ts";
import { folderOf as folderOfPath } from "../skill-copies.ts";

// A skill as the duplicate check sees it: its file on disk and its text decide whether a twin matters.
export type Entry = { name: string; path: string; dir: string; real: string; text: string };
// `dir`: the folder the agent starts in for the hiding to happen, when it takes one.
export type Clash = { key: MessageKey; path: string; other: string; dir?: string };

// How a harness treats two skills it takes for one. `together`: it sees both at once. `ahead`: `a` stays
// and `b` goes for "hidden", or `a` names the pair for the others.
type Way = {
  key: MessageKey;
  together: (a: Entry, b: Entry) => boolean;
  ahead: (a: Entry, b: Entry, order: (one: Entry) => number) => boolean;
};

const onWay = (a: Entry, b: Entry) => isWithin(a.dir, b.dir) || isWithin(b.dir, a.dir);
const sameName = (a: Entry, b: Entry) => a.name === b.name;
const earlier: Way["ahead"] = (a, b, order) => order(a) < order(b);
const folderOf = (entry: Entry) => folderOfPath(entry.path);
const AGENTS = /(^|\/)\.agents\/skills\//;

const HIDDEN = "lint.duplicateSkillHidden" as const;
const HIDDEN_IN = "lint.duplicateSkillHiddenIn" as const;
const TWICE = "lint.duplicateSkillTwice" as const;
const RANDOM = "lint.duplicateSkillRandom" as const;

// What real runs showed: Claude Code lets the folder nearer the cwd win once the agent starts there, Gemini CLI takes `.agents` over
// `.gemini` and the first by path, Cursor CLI keeps one skill per folder, the first its walk of the disk meets,
// and lists two folders of one name both, Codex lists both, and OpenCode keeps whichever read ends last.
const WAYS: Record<HarnessId, Way[]> = {
  "claude-code": [
    { key: HIDDEN_IN, together: (a, b) => sameName(a, b) && onWay(a, b), ahead: (a, b) => a.dir.length > b.dir.length },
  ],
  "gemini-cli": [
    {
      key: HIDDEN,
      together: (a, b) => sameName(a, b) && a.dir === b.dir,
      ahead: (a, b) => (AGENTS.test(a.path) !== AGENTS.test(b.path) ? AGENTS.test(a.path) : a.path < b.path),
    },
  ],
  "cursor-cli": [
    { key: "lint.duplicateSkillFolderRandom", together: (a, b) => folderOf(a) === folderOf(b), ahead: earlier },
    {
      key: TWICE,
      together: (a, b) => sameName(a, b) && a.dir === b.dir && folderOf(a) !== folderOf(b),
      ahead: earlier,
    },
  ],
  codex: [{ key: TWICE, together: (a, b) => sameName(a, b) && onWay(a, b), ahead: earlier }],
  opencode: [{ key: RANDOM, together: (a, b) => sameName(a, b) && onWay(a, b), ahead: earlier }],
};

// One finding per skill that a twin with other text hides, doubles, or makes a matter of chance. A symlink or
// a copy with the same text is one skill to the model, whatever the harness does with it.
export const clashesOf = (harness: HarnessId, entries: readonly Entry[]): Clash[] => {
  const order = (entry: Entry) => entries.indexOf(entry);
  const found: Clash[] = [];
  const hidden = new Set<string>();
  for (const way of WAYS[harness]) {
    for (const entry of entries.filter((one) => !hidden.has(one.path))) {
      const twin = entries.find(
        (other) =>
          other !== entry &&
          !hidden.has(other.path) &&
          way.together(other, entry) &&
          other.real !== entry.real &&
          other.text !== entry.text &&
          way.ahead(other, entry, order),
      );
      if (twin === undefined || found.some((one) => one.path === entry.path)) continue;
      found.push({ key: way.key, path: entry.path, other: twin.path, ...(way.key === HIDDEN_IN && { dir: twin.dir }) });
    }
    for (const one of found.filter((clash) => clash.key === HIDDEN)) hidden.add(one.path);
  }
  return found;
};
