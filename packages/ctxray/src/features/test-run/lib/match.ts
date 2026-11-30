import { join } from "node:path";
import { isGlob } from "#shared/glob/index.ts";
import type { Contents } from "./contents.ts";
import { fail } from "./failure.ts";
import { describeSet, type Item, isItemSet, itemsOf, matchesId, selectSet } from "./rules.ts";
import type { CellScope } from "./scope.ts";
import { isSubject, type Subject, subjectKind, type Target } from "./selectors.ts";

export type Verb = "loads" | "lists";
type Atom = { kind: "rule" | "skill" | "mcp" | "tool"; id: string; path: string | undefined };
type Mode = "all" | "any" | "only" | "nothing";
export type Compiled = { label: string; mode: Mode; atoms: readonly Atom[] };

const clean = (path: string) => path.replace(/^\.\//, "");

const labelOf = (target: Target): string => {
  if (typeof target === "string") return JSON.stringify(target);
  if (isItemSet(target)) return describeSet(target);
  if (Array.isArray(target)) return `[${target.map(labelOf).join(", ")}]`;
  const subject = target as Subject;
  switch (subjectKind(subject)) {
    case "rule":
      return `rule(${(subject as { path: string }).path})`;
    case "skill":
      return `skill(${(subject as { name: string }).name})`;
    case "mcp":
      return `mcp(${(subject as { server: string }).server})`;
    case "mcpTool": {
      const { server, name } = subject as { server: string; name: string };
      return `mcp(${server}).tool(${name})`;
    }
    case "only":
      return `only(${labelOf((subject as { of: Target }).of)})`;
    case "anyOf":
      return `anyOf(${labelOf((subject as { of: Target }).of)})`;
    default:
      return "nothing()";
  }
};

const fromItem = (item: Item): Atom =>
  item.kind === "rule"
    ? { kind: "rule", id: item.path, path: item.path }
    : { kind: "skill", id: item.name ?? item.path, path: item.path };

// A string names whatever it matches: a rule or skill by path, a skill or MCP server by name, a project file,
// or every rule and skill a glob matches. A name two kinds share is a question only the test can answer.
const fromString = (scope: CellScope, value: string): Atom[] => {
  const id = clean(value);
  const items = itemsOf(scope.workspace.project, scope.inventory);
  if (isGlob(id)) {
    const matched = items.filter((item) => matchesId(item, id));
    if (matched.length === 0) fail("select.noMatch", { id: value, harness: scope.harness });
    return matched.map(fromItem);
  }
  const found: Atom[] = [
    ...items.filter((item) => item.path === id || item.name === id).map(fromItem),
    ...scope.inventory.mcp
      .filter((server) => server.name === id)
      .map((): Atom => ({ kind: "mcp", id, path: undefined })),
  ];
  if (found.length === 0 && scope.workspace.project.files.includes(id)) return [{ kind: "rule", id, path: id }];
  const kinds = [...new Set(found.map((atom) => atom.kind))];
  if (kinds.length > 1) fail("select.ambiguous", { id: value, kinds: kinds.join(", ") });
  const [first] = found;
  if (!first) fail("select.unknown", { id: value, harness: scope.harness });
  return [first as Atom];
};

const atomsOf = (scope: CellScope, target: Target): Atom[] => {
  if (typeof target === "string") return fromString(scope, target);
  if (isItemSet(target)) return selectSet(scope, target).map(fromItem);
  if (Array.isArray(target)) return target.flatMap((one) => atomsOf(scope, one));
  const subject = target as Subject;
  switch (subjectKind(subject)) {
    case "rule": {
      const path = clean((subject as { path: string }).path);
      return [{ kind: "rule", id: path, path }];
    }
    case "skill": {
      const name = (subject as { name: string }).name;
      const path = scope.inventory.skills.find((one) => one.name === name)?.path;
      return [{ kind: "skill", id: name, path }];
    }
    case "mcp":
      return [{ kind: "mcp", id: (subject as { server: string }).server, path: undefined }];
    case "mcpTool": {
      const { server, name } = subject as { server: string; name: string };
      return [{ kind: "tool", id: `${server}/${name}`, path: undefined }];
    }
    default:
      return fail("select.nested", { subject: labelOf(target) });
  }
};

export const compile = (scope: CellScope, target: Target): Compiled => {
  const label = labelOf(target);
  const kind = isSubject(target) ? subjectKind(target) : undefined;
  const of = (target as { of?: Target }).of as Target;
  const compiled: Compiled =
    kind === "nothing"
      ? { label, mode: "nothing", atoms: [] }
      : kind === "only" || kind === "anyOf"
        ? { label, mode: kind === "only" ? "only" : "any", atoms: atomsOf(scope, of) }
        : { label, mode: "all", atoms: atomsOf(scope, target) };
  for (const atom of compiled.atoms) if (atom.path) scope.seen.add(join(scope.workspace.root, atom.path));
  return compiled;
};

const isAtom = (atom: Atom, entry: { path?: string | undefined; name?: string }) =>
  atom.kind === "rule" ? entry.path === atom.id : entry.name === atom.id || (!!atom.path && entry.path === atom.path);

const present = (atom: Atom, contents: Contents, verb: Verb) => {
  if (atom.kind === "mcp") return contents.servers.includes(atom.id);
  if (atom.kind === "tool") return contents.tools.includes(atom.id);
  if (atom.kind === "rule") return contents.rules.some((entry) => isAtom(atom, entry));
  return (verb === "lists" ? contents.listed : contents.loaded).some((entry) => isAtom(atom, entry));
};

// What else loaded on demand: rules by path or intent and skill bodies, or for lists() other listed skills.
const extras = (atoms: readonly Atom[], contents: Contents, verb: Verb) => {
  const mine = (entry: { path?: string | undefined; name?: string }) => atoms.some((atom) => isAtom(atom, entry));
  if (verb === "lists") return contents.listed.filter((entry) => !mine(entry)).map((entry) => entry.name);
  return [
    ...contents.rules.filter((entry) => (contents.diff || entry.activation !== "always") && !mine(entry)),
    ...contents.loaded.filter((entry) => !mine(entry)),
  ].map((entry) => ("name" in entry ? entry.name : entry.path));
};

export type Outcome = { all: boolean; any: boolean; missing: string[]; present: string[]; extra: string[] };

// `all` is what the plain check asks for, `any` what its `.not` forbids.
export const evaluate = (compiled: Compiled, contents: Contents, verb: Verb): Outcome => {
  if (verb === "lists" && compiled.atoms.some((atom) => atom.kind !== "skill")) fail("select.listsSkills");
  const here = compiled.atoms.filter((atom) => present(atom, contents, verb)).map((atom) => atom.id);
  const missing = compiled.atoms.map((atom) => atom.id).filter((id) => !here.includes(id));
  const extra = compiled.mode === "only" || compiled.mode === "nothing" ? extras(compiled.atoms, contents, verb) : [];
  const holds = {
    all: compiled.atoms.length > 0 && missing.length === 0,
    any: here.length > 0,
    only: missing.length === 0 && extra.length === 0,
    nothing: extra.length === 0,
  };
  const value = compiled.mode === "all" ? holds.all : compiled.mode === "any" ? holds.any : holds[compiled.mode];
  return { all: value, any: compiled.mode === "all" ? holds.any : value, missing, present: here, extra };
};

// Everything in context, for the line that says what the check received.
export const shownOf = (contents: Contents, verb: Verb) =>
  (verb === "lists"
    ? contents.listed.map((entry) => entry.name)
    : [
        ...contents.rules.map((entry) => entry.path),
        ...contents.loaded.map((entry) => entry.name),
        ...contents.servers.map((server) => `mcp(${server})`),
      ]
  ).join(", ") || "—";
