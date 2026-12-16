import { realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import {
  checkFiles,
  checkReach,
  DEFAULT_HARNESSES,
  type FileCheckSettings,
  findRoot,
  type Inventory,
  openProject,
  type Problem,
  type Project,
  type Scope,
  STATIC_ADAPTERS,
  type StaticAdapter,
} from "#entities/harness/index.ts";
import type { Config } from "#entities/user-config/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import { type InspectedHarness, toInspection } from "./inspection.ts";

export type InspectRequest = {
  harnesses?: readonly HarnessId[] | undefined;
  // The files the agent works with, relative to where ctxray runs, which is also where the agent starts.
  files?: readonly string[] | undefined;
  differences?: boolean | undefined; // warn when the harnesses get different instructions, true by default
};

export type InspectResult = {
  root: string;
  scope: Scope;
  harnesses: InspectedHarness[];
  // Asked for, but ctxray can't read their files yet.
  unsupported: HarnessId[];
};

// The flag wins, then the harnesses the config tests, then every harness ctxray can read, the editors that read
// their CLI's files left out.
const chooseHarnesses = (request: InspectRequest, config: Config): readonly HarnessId[] => {
  const configured = Object.keys(config.harnesses) as HarnessId[];
  return request.harnesses ?? (configured.length > 0 ? configured : DEFAULT_HARNESSES);
};

const byPlace = (a: Problem, b: Problem) => a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0);

const inspectOne = async (
  project: Project,
  adapter: StaticAdapter,
  inventory: Inventory,
  scope: Scope,
  unread: readonly Problem[],
  settings: FileCheckSettings,
): Promise<InspectedHarness> => {
  const problems = await checkFiles(project, inventory, inventory.harness, settings, unread);
  return toInspection(adapter.resolve(inventory, scope), inventory, scope, problems.toSorted(byPlace));
};

export const createInspectAction =
  (config: Config, cwd: string) =>
  async (request: InspectRequest = {}): Promise<InspectResult> => {
    const here = await realpath(cwd);
    const { root, dir } = await findRoot(here);
    const inRoot = (path: string) => relative(root, path).split(sep).join("/");
    // A file outside the repository loads nothing.
    const files = (request.files ?? []).map((file) => inRoot(resolve(here, file))).filter((f) => !f.startsWith(".."));
    const scope: Scope = { cwd: inRoot(dir), files };
    const project = await openProject(root);
    const ids = chooseHarnesses(request, config);
    const readable = ids.flatMap((id) => {
      const adapter = STATIC_ADAPTERS[id];
      return adapter ? [{ id, adapter }] : [];
    });
    const inventories = await Promise.all(readable.map(({ adapter }) => adapter.discover(project)));
    const unread = await checkReach(
      project,
      Object.fromEntries(readable.map(({ id }, index) => [id, inventories[index]])),
      { differences: (request.differences ?? true) && !config.ignoreHarnessDifferences },
    );
    const harnesses = await Promise.all(
      readable.map(({ id, adapter }, index) =>
        inspectOne(project, adapter, inventories[index] as Inventory, scope, unread[id] ?? [], {
          lint: config.lint,
          limits: config.limitsInput,
          redact: config.redact.patterns,
        }),
      ),
    );
    return { root, scope, harnesses, unsupported: ids.filter((id) => !STATIC_ADAPTERS[id]) };
  };
createInspectAction.inject = ["config", "cwd"] as const;
export type InspectAction = ReturnType<typeof createInspectAction>;
