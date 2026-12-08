import braces from "braces";
import ignore, { type Ignore } from "ignore";

export type GlobProblem = "empty" | "unbalanced" | "outside";

const PAIRS: Record<string, string> = { "{": "}", "[": "]" };

// Bun.Glob accepts anything and matches nothing for a broken pattern, so a pattern gets checked before use.
export const globProblem = (pattern: string): GlobProblem | undefined => {
  if (pattern.trim() === "") return "empty";
  const open: string[] = [];
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index] ?? "";
    if (char === "\\") index++;
    else if (char in PAIRS) open.push(PAIRS[char] ?? "");
    else if (char === "}" || char === "]") {
      if (open.pop() !== char) return "unbalanced";
    }
  }
  if (open.length > 0) return "unbalanced";
  return pattern.split("/").includes("..") ? "outside" : undefined;
};

// Claude Code expands braces up to this many patterns. Past it the pattern stays as written and its braces
// match literally, so it matches nothing.
const BRACE_BUDGET = 1000;
const matchers = new Map<string, Ignore>();
// `ignore` keeps the answer for every path it was asked about, and for each folder above it, in every matcher.
// A glob over 70,000 files against hundreds of rules grew that to millions of objects. Past this many lookups
// the matchers start afresh: building them again takes milliseconds, the answers stay the same.
let limit = 200_000;
let lookups = 0;

// The config's `cache.globs`. 0 keeps every answer.
export const limitGlobAnswers = (count: number) => {
  limit = count;
  lookups = 0;
  matchers.clear();
};

const expand = (pattern: string): string[] => {
  try {
    const expanded = braces.expand(pattern);
    return expanded.length > BRACE_BUDGET ? [pattern] : expanded;
  } catch {
    return [pattern];
  }
};

// .gitignore rules, as `ignore` implements them, plus brace expansion: `*.md` matches at any depth, a leading
// slash anchors the pattern, a trailing one takes the whole folder. `path` is relative, with `/`.
export const matchesGitignore = (pattern: string, path: string): boolean => {
  if (limit > 0 && ++lookups > limit) {
    matchers.clear();
    lookups = 1;
  }
  let matcher = matchers.get(pattern);
  if (!matcher) {
    matcher = ignore().add(expand(pattern.trim()));
    matchers.set(pattern, matcher);
  }
  return matcher.ignores(path);
};

// A set of .gitignore patterns as one matcher: a later `!pattern` takes a path back out.
export const gitignoreMatcher = (patterns: readonly string[]) => {
  const matcher = ignore().add(patterns.flatMap((pattern) => expand(pattern.trim())));
  return (path: string): boolean => path !== "" && matcher.ignores(path);
};

// One .gitignore file as git reads it: true when it hides the path, false when a `!pattern` takes it back,
// undefined when it says nothing. A folder's path ends with `/`.
export const gitignoreRules = (lines: readonly string[]) => {
  const matcher = ignore().add([...lines]);
  return (path: string): boolean | undefined => {
    const { ignored, unignored } = matcher.test(path);
    return ignored ? true : unignored ? false : undefined;
  };
};

export const isGlob = (pattern: string): boolean => /[*?[\]{}]/.test(pattern);
