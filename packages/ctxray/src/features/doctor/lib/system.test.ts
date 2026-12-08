import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { systemChecks } from "./system.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// A PATH with only the tools given, each answering --version.
const pathWith = (tools: readonly string[]) => {
  const dir = mkdtempSync(join(tmpdir(), "ctxray-doctor-"));
  dirs.push(dir);
  for (const tool of tools) {
    writeFileSync(join(dir, tool), `#!/bin/sh\necho "${tool} 14.1.1"\n`);
    chmodSync(join(dir, tool), 0o755);
  }
  return dir;
};

// Inside a container the container is the sandbox: telling the user to run in one would send them in circles.
test.each([
  [true, { status: "ok", key: "doctor.inContainer" }],
  [false, { status: "info", key: "doctor.containerSandbox" }],
] as const)("Linux, in a container: %p", async (inside, expected) => {
  const checks = await systemChecks({ PATH: pathWith([]) }, "freebsd", async () => inside);
  expect(checks.filter((one) => one.key === "doctor.inContainer" || one.key === "doctor.containerSandbox")).toEqual([
    expected,
  ]);
});

// OpenCode's skill tool searches with ripgrep and fails without it, and ctxray's network keeps OpenCode from
// downloading its own.
test.each([
  [["rg"], { status: "ok", key: "doctor.ripgrep", params: { version: "14.1.1" } }],
  [[], { status: "warning", key: "doctor.noRipgrep" }],
] as const)("ripgrep on PATH: %p", async (tools, expected) => {
  const checks = await systemChecks({ PATH: pathWith(tools) }, "freebsd");
  expect(checks.filter((one) => one.key.includes("ipgrep"))).toEqual([expected]);
});
