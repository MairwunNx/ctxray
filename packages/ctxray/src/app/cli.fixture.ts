import { Writable } from "node:stream";
import { runCli } from "./cli.ts";
import { createContainer } from "./container.ts";

// Runs the CLI in `cwd` against a piped stdout, so it renders plain text.
// A test that starts ctxray and git several times: a Windows runner needs more than the default 5 seconds for it.
export const SLOW = 30_000;

export const runIn = async (cwd: string, args: string[], env: Record<string, string> = {}) => {
  let stdout = "";
  let stderr = "";
  const out = new Writable({
    write: (chunk, _, done) => {
      stdout += chunk;
      done();
    },
  }) as NodeJS.WriteStream;
  const code = await runCli(args, { env, stdout: out, stderr: { write: (text) => (stderr += text) }, cwd }, (dir) =>
    createContainer(env, dir),
  );
  return { code, stdout, stderr };
};
