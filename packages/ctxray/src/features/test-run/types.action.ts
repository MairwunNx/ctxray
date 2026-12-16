import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_HARNESSES, findRoot } from "#entities/harness/index.ts";
import type { Config } from "#entities/user-config/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import { relativePosix } from "#shared/infra/index.ts";
import { collectFile, findTestFiles } from "./lib/collect.ts";
import { type ProjectNames, renderTypes, TYPES_FILE } from "./lib/project-types.ts";
import { createWorkspaces } from "./lib/workspace.ts";

export type TypesResult = { file: string; names: ProjectNames; state: "written" | "fresh" | "stale" };

// `ctxray types`: the names a test may pass to rule(), skill(), and mcp(), from the repository and every fixture its
// suites name, for the harnesses of the config. `check` only compares, for CI.
export const createTypesAction =
  (config: Config, cwd: string) =>
  async ({ out, check }: { out?: string | undefined; check: boolean }): Promise<TypesResult> => {
    const here = await realpath(cwd);
    const { root } = await findRoot(here);
    const workspaces = createWorkspaces();
    const repository = await workspaces(root);
    const fixtures = new Set<string>();
    for (const file of findTestFiles(repository.project, "")) {
      const { tests } = await collectFile(file, "types");
      for (const test of tests) if (test.fixture) fixtures.add(test.fixture);
    }
    const configured = Object.keys(config.harnesses) as HarnessId[];
    const harnesses = configured.length > 0 ? configured : DEFAULT_HARNESSES;
    const names = { rules: [] as string[], skills: [] as string[], mcp: [] as string[] };
    for (const dir of [root, ...fixtures]) {
      const workspace = await workspaces(dir);
      for (const harness of harnesses) {
        const inventory = await workspace.inventoryOf(harness);
        names.rules.push(...inventory.instructions.map((one) => one.path));
        names.skills.push(...inventory.skills.map((one) => one.name));
        names.mcp.push(...inventory.mcp.map((one) => one.name));
      }
    }
    const target = out ? join(here, out) : join(root, TYPES_FILE);
    const text = renderTypes(names);
    const handle = Bun.file(target);
    const current = (await handle.exists()) ? await handle.text() : undefined;
    const file = relativePosix(here, target) || TYPES_FILE;
    const unique = {
      rules: [...new Set(names.rules)],
      skills: [...new Set(names.skills)],
      mcp: [...new Set(names.mcp)],
    };
    if (current === text) return { file, names: unique, state: "fresh" };
    if (check) return { file, names: unique, state: "stale" };
    await Bun.write(target, text);
    return { file, names: unique, state: "written" };
  };
createTypesAction.inject = ["config", "cwd"] as const;
export type TypesAction = ReturnType<typeof createTypesAction>;
