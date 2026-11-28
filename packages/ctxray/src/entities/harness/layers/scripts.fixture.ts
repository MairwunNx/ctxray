import { afterAll } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HarnessId } from "#shared/contract/index.ts";
import { STATIC_ADAPTERS } from "../adapters.ts";
import type { Inventory, Problem } from "../inventory.ts";
import { openProject, type Project } from "../project.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

// A temporary project: files with `+x` in their name get the execute bit, and the suffix comes off.
export const runOn = async (
  harness: HarnessId,
  files: Record<string, string>,
  check: (project: Project, inventory: Inventory) => Promise<Problem[]>,
) => {
  const root = mkdtempSync(join(tmpdir(), "ctxray-scripts-"));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const path = name.replace(/\+x$/, "");
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
    chmodSync(join(root, path), name.endsWith("+x") ? 0o755 : 0o644);
  }
  const project = await openProject(root);
  const adapter = STATIC_ADAPTERS[harness];
  if (!adapter) throw new Error(harness);
  const found = await check(project, await adapter.discover(project));
  return found.map(({ severity, key, path, line, params }) => `${severity} ${key} ${path}:${line} ${params["script"]}`);
};
