import { type Problem, problem } from "../inventory.ts";

type Server = { name: string; enabled: boolean };

// Codex starts a server only under such a name, and skips any other with a line in its log (0.174.0).
const STARTS = /^[a-zA-Z0-9_:@/.-]+$/;

// The model calls a server by its name with every character outside [a-zA-Z0-9_] turned into `_`. When two
// names meet there, each gets the first 12 hex digits of a SHA-1 of its own (0.174.0, codex-mcp tools.rs).
const callable = (name: string) => name.replace(/[^a-zA-Z0-9_]/g, "_");
const hashed = (name: string) =>
  `mcp__${callable(name)}_${new Bun.CryptoHasher("sha1").update(`${name}\0${name}\0`).digest("hex").slice(0, 12)}`;

export const lineOf = (lines: readonly string[], name: string) => {
  const index = lines.findIndex((line) => {
    const header = /^\s*\[mcp_servers\.(.+)\]\s*(?:#.*)?$/.exec(line)?.[1]?.trim();
    return header === name || header === JSON.stringify(name) || header === `'${name}'`;
  });
  return index === -1 ? undefined : index + 1;
};

// `mcp-name`: a server name Codex won't start, and two names the model would see as one.
export const mcpNameProblems = (servers: readonly Server[], path: string, text: string): Problem[] => {
  const lines = text.split("\n");
  const enabled = servers.filter((server) => server.enabled);
  const invalid = enabled
    .filter(({ name }) => !STARTS.test(name))
    .map(({ name }) => problem("lint.mcpNameInvalid", "error", path, { name }, lineOf(lines, name)));
  const started = enabled.filter(({ name }) => STARTS.test(name));
  const clashes = started.flatMap(({ name }) => {
    const other = started.find((one) => one.name !== name && callable(one.name) === callable(name));
    return other
      ? [
          problem(
            "lint.mcpNameClash",
            "warning",
            path,
            { name, other: other.name, wire: hashed(name) },
            lineOf(lines, name),
          ),
        ]
      : [];
  });
  return [...invalid, ...clashes];
};
