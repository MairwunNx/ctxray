// Finds the script a hook or an MCP server starts, when it lives in the project: `./scripts/x.sh`,
// `$CLAUDE_PROJECT_DIR/.claude/hooks/x.sh`, or `node tools/server.js`. A bare name goes through PATH, which
// differs between your machine and CI, and an absolute path is `absolute-path`'s business, so both stay out.
export type Script = { path: string; direct: boolean }; // direct: started as the program, so it needs +x

const PROJECT_DIR = /^\$\{?(?:CLAUDE|GEMINI|CURSOR)_PROJECT_DIR\}?(?=\/)/;
const INTERPRETERS = new Set([
  "node",
  "bun",
  "deno",
  "python",
  "python3",
  "sh",
  "bash",
  "zsh",
  "tsx",
  "ruby",
  "perl",
  "php",
]);
const SCRIPT = /\.(?:[cm]?js|ts|py|sh|rb|pl|php)$/;

// Shell words of the first simple command, quotes removed: `"$CLAUDE_PROJECT_DIR"/x.sh --fix` is two words.
export const shellWords = (command: string): string[] => {
  const words: string[] = [];
  let word = "";
  let quote = "";
  let started = false;
  for (const char of command) {
    if (quote !== "") {
      if (char === quote) quote = "";
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) words.push(word);
      word = "";
      started = false;
    } else if (";|&".includes(char)) break;
    else {
      word += char;
      started = true;
    }
  }
  if (started && quote === "") words.push(word);
  return words.filter((one) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(one));
};

// The path relative to `base` (a folder from the project root), or nothing when PATH or the machine decides.
const projectPath = (word: string, base: string): string | undefined => {
  const fromRoot = PROJECT_DIR.test(word);
  const rest = fromRoot ? word.replace(PROJECT_DIR, "").slice(1) : word;
  if (rest.startsWith("/") || rest.startsWith("~") || rest.includes("$") || /[*?[{]/.test(rest)) return undefined;
  if (!fromRoot && !rest.includes("/")) return undefined;
  const parts: string[] = fromRoot || base === "" ? [] : base.split("/");
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return undefined; // leaves the project
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
};

// The program itself when it's a project path, else the script an interpreter runs, like `node tools/x.js`.
export const scriptOf = (words: readonly string[], base: string): Script | undefined => {
  const [program, ...args] = words;
  if (program === undefined) return undefined;
  const own = projectPath(program, base);
  if (own !== undefined) return { path: own, direct: true };
  if (!INTERPRETERS.has(program.split("/").at(-1) ?? "")) return undefined;
  const target = args.find((arg) => !arg.startsWith("-") && arg !== "run");
  if (target === undefined || !(target.includes("/") || SCRIPT.test(target))) return undefined;
  const path = projectPath(target.includes("/") ? target : `./${target}`, base);
  return path === undefined ? undefined : { path, direct: false };
};
