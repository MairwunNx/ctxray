import { Component } from "#shared/contract/index.ts";
import { fail } from "./failure.ts";
import { compile } from "./match.ts";
import { currentCell } from "./scope.ts";
import type { Target } from "./selectors.ts";

type Counted = { tokens: number };

export type TokenSource = {
  total: number;
  byComponent: Partial<Record<Component, number>>;
  byMcpServer: Readonly<Record<string, number>> | undefined; // undefined: L3 doesn't know MCP schemas
  rules: readonly ({ path: string } & Counted)[];
  skills: {
    listed: readonly ({ name: string; path: string } & Counted)[];
    loaded: readonly ({ name: string; path: string } & Counted)[];
  };
  tools: readonly ({ server: string; name: string } & Counted)[];
};

// `loadout.tokens()` is the whole context, `tokens("rules")` one component, `tokens(rule(…))`,
// `tokens(skill(…))`, and `tokens(mcp(…))` one entry, a list or a set their sum.
export type Tokens = ((of?: Component | Target) => number) & {
  exact: boolean; // true only when the provider counted them
  method: string;
  framing: number | undefined; // exact counts: what no component owns
};

const COMPONENTS: readonly string[] = Component.options;

const missing = (id: string, what: string, present: readonly string[]): never =>
  fail("expect.noEntry", { id, what, present: present.join(", ") || "—" });

export const tokensOf = (
  source: TokenSource,
  meta: { exact: boolean; method: string; framing: number | undefined },
): Tokens => {
  const ruleTokens = (id: string) => {
    const found = source.rules.find((rule) => rule.path === id);
    return found
      ? found.tokens
      : missing(
          id,
          "rules",
          source.rules.map((rule) => rule.path),
        );
  };
  // A skill's description in the listing, and its body once it loads.
  const skillTokens = (id: string, path: string | undefined) => {
    const all = [...source.skills.listed, ...source.skills.loaded];
    const entries = all.filter((skill) => skill.name === id || (path !== undefined && skill.path === path));
    if (entries.length === 0)
      missing(
        id,
        "skills",
        source.skills.listed.map((skill) => skill.name),
      );
    return entries.reduce((sum, skill) => sum + skill.tokens, 0);
  };
  const serverTokens = (id: string) => {
    const servers = source.byMcpServer ?? fail("tokens.noMcpSchemas");
    return servers[id] ?? missing(id, "mcp", Object.keys(servers));
  };
  const toolTokens = (id: string) => {
    const found = source.tools.find((tool) => `${tool.server}/${tool.name}` === id);
    return found
      ? found.tokens
      : missing(
          id,
          "mcp.tools",
          source.tools.map((tool) => `${tool.server}/${tool.name}`),
        );
  };
  const count = (of?: Component | Target): number => {
    if (of === undefined) return source.total;
    if (typeof of === "string" && COMPONENTS.includes(of)) return source.byComponent[of as Component] ?? 0;
    const { atoms } = compile(currentCell(), of as Target);
    return atoms.reduce((sum, atom) => {
      if (atom.kind === "rule") return sum + ruleTokens(atom.id);
      if (atom.kind === "skill") return sum + skillTokens(atom.id, atom.path);
      return sum + (atom.kind === "mcp" ? serverTokens(atom.id) : toolTokens(atom.id));
    }, 0);
  };
  return Object.assign(count, meta);
};
