import { gitleaksPatterns } from "./gitleaks.ts";
import { BUILTIN_PATTERNS, type Found, type Pattern } from "./patterns.ts";

export type Redactor = {
  text: (value: string) => string;
  value: <T>(value: T) => T;
};

// Header and field names whose whole value is a secret, whatever it looks like.
const SECRET_KEYS =
  /^(?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|client[-_]secret|[\w-]*api[-_]key)$/i;

export const marker = (id: string) => `⟦redacted:${id}⟧`;

const global = (regex: RegExp) => (regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`));

// A replace() callback gets the groups, then the offset, the text, and named groups when the regex has any.
const foundOf = (args: unknown[]): Found => {
  const tail = typeof args.at(-1) === "object" ? args.slice(0, -1) : args;
  return {
    match: tail[0] as string,
    groups: tail.slice(1, -2) as (string | undefined)[],
    offset: tail.at(-2) as number,
    text: tail.at(-1) as string,
  };
};

const apply = (text: string, pattern: Pattern) => {
  const { id, regex, accept, secret } = pattern;
  return text.replace(regex, (...args: unknown[]) => {
    const found = foundOf(args);
    if (accept && !accept(found.match)) return found.match;
    if (!secret) return marker(id);
    const part = secret(found);
    return part === undefined ? found.match : found.match.replace(part, marker(id));
  });
};

// A value this short is no secret, and hiding it everywhere would cut words apart: `1`, `dev`, `true`.
const HIDDEN_MIN = 8;
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const literals = (values: readonly string[]): Pattern[] =>
  values
    .filter((value) => value.length >= HIDDEN_MIN)
    .map((value) => ({ id: "env", regex: new RegExp(literal(value), "g") }));

// `keys`: the whole value of a secret field goes too, whatever it looks like.
const redactorOf = (patterns: readonly Pattern[], keys: boolean): Redactor => {
  // A pattern with keywords runs only on a text that holds one of them. The lower-case text gets made once and
  // again only after a pattern changed the text: once per keyword, it took most of the time L1 spent.
  const text = (value: string) => {
    let current = value;
    let lower = value.toLowerCase();
    for (const pattern of patterns) {
      if (pattern.keywords && !pattern.keywords.some((keyword) => lower.includes(keyword))) continue;
      const next = apply(current, pattern);
      if (next === current) continue;
      current = next;
      lower = next.toLowerCase();
    }
    return current;
  };

  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        keys && SECRET_KEYS.test(key) ? marker("secret-field") : walk(inner),
      ]),
    );
  };

  return { text, value: <T>(value: T) => (patterns.length === 0 && !keys ? value : (walk(value) as T)) };
};

// `values` are known secrets, like the user's variables a run passes to MCP servers: they go first, whatever
// they look like. ctxray's own patterns run next, then the gitleaks rules, then the configured ones.
export const createRedactor = (extra: readonly RegExp[] = [], values: readonly string[] = []): Redactor =>
  redactorOf(
    [
      ...literals(values),
      ...BUILTIN_PATTERNS,
      ...gitleaksPatterns(),
      ...extra.map((regex) => ({ id: "custom", regex: global(regex) })),
    ],
    true,
  );

// Only the known secrets, nothing else changes: for what ctxray reads back, like a harness's requests.
export const hideValues = (values: readonly string[]): Redactor => redactorOf(literals(values), false);
