import type { Inventory, Project } from "#entities/harness/index.ts";
import type { Activation } from "#shared/contract/index.ts";
import { isGlob, matchesGitignore } from "#shared/glob/index.ts";
import { fail } from "./failure.ts";
import { type CellScope, currentCell } from "./scope.ts";

export type ItemSelector = {
  owner?: string | readonly string[]; // CODEOWNERS owners, like "@acme/payments"
  under?: string; // a folder or a glob, relative to the project root
  activation?: Activation | readonly Activation[];
  except?: string | readonly string[]; // paths, skill names, or globs to leave out
};

// A rule or a skill as the harness has it, with the files that would load it.
export type Item = {
  kind: "rule" | "skill";
  path: string;
  name: string | undefined; // a skill's name
  dir: string; // the directory it applies to
  activation: Activation;
  globs: readonly string[];
  matchingFiles: (options?: { sample?: number }) => string[];
  nonMatchingFile: () => string | undefined;
};
export type Rule = Item;

export type SetKind = "rules" | "skills";
const SET = Symbol("ctxray.set");

// A lazy selection: which rules or skills match depends on the harness, so it resolves inside a test.
export type ItemSet<K extends SetKind = SetKind> = {
  readonly [SET]: { of: K; selectors: readonly ItemSelector[] };
  where: (selector: ItemSelector) => ItemSet<K>;
  readonly root: string; // where the selected items live: the `under` folder or their common directory
};

export const isItemSet = (value: unknown): value is ItemSet =>
  typeof value === "object" && value !== null && SET in value;

export const setKind = (set: ItemSet): SetKind => set[SET].of;

const listOf = <T>(value: T | readonly T[] | undefined): readonly T[] | undefined =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value as T];

const isWithin = (path: string, dir: string) => dir === "" || path === dir || path.startsWith(`${dir}/`);

// Evenly spread over the list, so a sample of 3 out of 300 files isn't three neighbours.
export const spread = (files: readonly string[], sample: number | undefined) =>
  sample === undefined || sample >= files.length
    ? [...files]
    : Array.from({ length: sample }, (_, index) => files[Math.floor((index * files.length) / sample)] ?? "");

type Base = Pick<Item, "kind" | "path" | "name" | "dir" | "activation" | "globs">;

const toItem = (files: readonly string[], base: Base): Item => {
  const { path, dir, globs } = base;
  const relative = (file: string) => (dir === "" ? file : file.slice(dir.length + 1));
  const matches = (file: string) =>
    file !== path &&
    isWithin(file, dir) &&
    (globs.length === 0 || globs.some((g) => matchesGitignore(g, relative(file))));
  return {
    ...base,
    matchingFiles: ({ sample }: { sample?: number } = {}) => spread(files.filter(matches), sample),
    nonMatchingFile: () => files.find((file) => file !== path && !matches(file)),
  };
};

// Sorted, so a sample stays the same whether git lists a file as tracked or new.
export const itemsOf = (project: Project, inventory: Inventory): Item[] => {
  const files = project.files.toSorted();
  return [
    ...inventory.instructions.map(({ path, dir, globs, activation }) =>
      toItem(files, {
        kind: "rule",
        path,
        name: undefined,
        dir,
        activation: activation ?? (globs ? "path" : "always"),
        globs: globs ?? [],
      }),
    ),
    ...inventory.skills.map(({ name, path, dir, listed, globs }) =>
      toItem(files, { kind: "skill", path, name, dir, activation: listed ? "intent" : "manual", globs: globs ?? [] }),
    ),
  ];
};

const trim = (dir: string) => dir.replace(/^\.\//, "").replace(/\/+$/, "").replace(/^\.$/, "");

// `except` and `under` take a path, a glob, or for `except` a skill's name too.
export const matchesId = (item: Pick<Item, "path" | "name">, id: string) =>
  item.path === id || item.name === id || (isGlob(id) && new Bun.Glob(id).match(item.path));

export const describeSet = (set: ItemSet) =>
  set[SET].selectors
    .map((selector, index) => `${index === 0 ? set[SET].of : ".where"}(${JSON.stringify(selector)})`)
    .join("");

const matcher = (scope: CellScope, set: ItemSet, selector: ItemSelector) => {
  const owners = listOf(selector.owner)?.map((owner) => owner.toLowerCase());
  const activations = listOf(selector.activation);
  const except = listOf(selector.except) ?? [];
  const { under } = selector;
  const { codeowners } = scope.workspace;
  if (owners && !codeowners) fail("select.noCodeowners", { selector: describeSet(set) });
  return (item: Item) =>
    (!owners || owners.some((owner) => codeowners?.ownersOf(item.path).includes(owner))) &&
    (!activations || activations.includes(item.activation)) &&
    (under === undefined ||
      (isGlob(under) ? new Bun.Glob(under).match(item.path) : isWithin(item.path, trim(under)))) &&
    !except.some((id) => matchesId(item, id));
};

// An empty set fails: a typo in a selector would otherwise pass as a test that checks nothing.
export const selectSet = (scope: CellScope, set: ItemSet): Item[] => {
  const { of, selectors } = set[SET];
  const kind = of === "rules" ? "rule" : "skill";
  const all = itemsOf(scope.workspace.project, scope.inventory).filter((item) => item.kind === kind);
  const items = selectors.reduce((left, selector) => left.filter(matcher(scope, set, selector)), all);
  if (items.length === 0) fail("select.empty", { selector: describeSet(set), harness: scope.harness });
  return items;
};

const staticPrefix = (pattern: string) => {
  const parts = trim(pattern).split("/");
  const first = parts.findIndex(isGlob);
  return (first === -1 ? parts : parts.slice(0, first)).join("/");
};

const commonDir = (dirs: readonly string[]) =>
  dirs.reduce((common, dir) => {
    const a = common.split("/");
    const b = dir.split("/");
    const length = a.findIndex((part, index) => part !== b[index]);
    return (length === -1 ? a : a.slice(0, length)).join("/");
  });

const itemSet = <K extends SetKind>(of: K, selectors: readonly ItemSelector[]): ItemSet<K> => ({
  [SET]: { of, selectors },
  where: (selector) => itemSet(of, [...selectors, selector]),
  get root() {
    const under = selectors.findLast((selector) => selector.under !== undefined)?.under;
    return under === undefined
      ? commonDir(selectSet(currentCell(), this).map((item) => item.dir))
      : staticPrefix(under);
  },
});

// `rules({ owner: "@acme/payments" })`: the instructions a selector picks. `skills()` does the same for skills.
export const rules = (selector: ItemSelector = {}): ItemSet<"rules"> => itemSet("rules", [selector]);
export const skills = (selector: ItemSelector = {}): ItemSet<"skills"> => itemSet("skills", [selector]);
