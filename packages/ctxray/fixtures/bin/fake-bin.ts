import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A command on PATH for tests: it appends its arguments to `log` and prints `output`. A shell script, and on Windows
// a .cmd, the way npm installs a CLI there.
export const fakeBin = (dir: string, name: string, { output, log }: { output?: string; log?: string }) => {
  if (process.platform === "win32") {
    const lines = ["@echo off", ...(log ? [`echo %*>>"${log}"`] : []), ...(output ? [`echo ${output}`] : [])];
    writeFileSync(join(dir, `${name}.cmd`), `${lines.join("\r\n")}\r\n`);
    return;
  }
  const lines = ["#!/bin/sh", ...(log ? [`echo "$@" >> "${log}"`] : []), ...(output ? [`echo "${output}"`] : [])];
  writeFileSync(join(dir, name), `${lines.join("\n")}\n`);
  chmodSync(join(dir, name), 0o755);
};

// What a fake command wrote to its log, with Windows line ends read as \n.
export const logOf = async (log: string) => (await Bun.file(log).text()).replaceAll("\r\n", "\n");
