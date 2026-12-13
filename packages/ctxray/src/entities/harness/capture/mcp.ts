import { appendFileSync } from "node:fs";
import { join } from "node:path";
import type { ShimConfig, ShimLine } from "#shared/mcp-shim/index.ts";
import { createRedactor } from "#shared/redact/index.ts";
import type { RunDirs } from "./isolate.ts";

// An HTTP MCP server behind the proxy: the harness talks to `url`, ctxray hears every message.
export type RemoteMcp = (
  target: string,
  onMessage: (line: Omit<ShimLine, "at">) => void,
) => { url: string; close: () => void };

export type McpRouting = { self: readonly string[]; shimEnv: Pick<ShimConfig, "env" | "unset" | "patterns"> };

// Puts every MCP server of a run behind ctxray: stdio ones behind the shim, HTTP ones behind the proxy. Both
// write the same log, `<logs>/<server>.jsonl`, so one reader serves both.
// `hide` comes once routing knows the user's variables the run passes on, before the harness starts: the shim
// gets their names and reads the values from its environment, the proxy's log gets the values.
export const routeMcp = (dirs: RunDirs, { self, shimEnv }: McpRouting, remoteMcp: RemoteMcp) => {
  const patterns = shimEnv.patterns.map(({ source, flags }) => new RegExp(source, flags));
  let redactor = createRedactor(patterns);
  const closers: (() => void)[] = [];
  const shims: string[] = [];
  const writeShim = (name: string, hide: readonly string[]) => {
    const config: ShimConfig = { ...shimEnv, log: join(dirs.logs, `${name}.jsonl`), hide: [...hide] };
    return Bun.write(join(dirs.logs, `${name}.shim.json`), JSON.stringify(config));
  };
  const shim = async (name: string, command: readonly unknown[]) => {
    shims.push(name);
    await writeShim(name, []);
    return [...self, "__mcp-shim", join(dirs.logs, `${name}.shim.json`), "--", ...command];
  };
  const remote = (name: string, url: string) => {
    const opened = remoteMcp(url, ({ from, message }) => {
      const line: ShimLine = { at: Date.now(), from, message: redactor.value(message) };
      appendFileSync(join(dirs.logs, `${name}.jsonl`), `${JSON.stringify(line)}\n`);
    });
    closers.push(opened.close);
    return opened.url;
  };
  const hide = async (variables: Readonly<Record<string, string>>) => {
    redactor = createRedactor(patterns, Object.values(variables));
    await Promise.all(shims.map((name) => writeShim(name, Object.keys(variables))));
  };
  const close = () => {
    for (const closer of closers) closer();
  };
  return { shim, remote, hide, close };
};
