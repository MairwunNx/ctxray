// A harness run executes the project's code: MCP servers and hooks start without asking in headless mode
// (ADR 0013). On macOS ctxray confines the run's writes to its own folder with sandbox-exec. Elsewhere the
// container CI runs in is the sandbox.
const quote = (path: string) => JSON.stringify(path);

export const sandboxProfile = (root: string) =>
  [
    "(version 1)",
    "(allow default)",
    "(deny file-write*",
    `  (require-not (require-any (subpath ${quote(root)}) (subpath "/private/tmp") (subpath "/dev"))))`,
  ].join("\n");

// Codex runs each command in bubblewrap. Where the system forbids new user namespaces, like Docker with its
// default seccomp profile, bwrap refuses with this line and no command runs: the model reads the refusal as
// the command's output, and a skill read through `cat` never arrives. The first such line, if any.
const BWRAP_REFUSAL = /bwrap: [^"\\]*?(?:namespace|Operation not permitted)[^"\\.]*\.?/;

export const sandboxRefusal = (body: unknown): string | undefined =>
  BWRAP_REFUSAL.exec(JSON.stringify(body) ?? "")?.[0];

// macOS refuses a sandbox inside a sandbox, so a harness that sandboxes its own commands, like Codex, runs
// without this one.
export const sandboxed = (command: readonly string[], root: string, platform = process.platform): string[] => {
  const tool = platform === "darwin" ? Bun.which("sandbox-exec") : null;
  return tool ? [tool, "-p", sandboxProfile(root), ...command] : [...command];
};
