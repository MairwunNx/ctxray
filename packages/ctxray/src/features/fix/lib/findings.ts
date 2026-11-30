import {
  checkFiles,
  checkPolicies,
  checkReach,
  type FileCheckSettings,
  findingId,
  type Inventory,
  type Problem,
  type Project,
  STATIC_ADAPTERS,
} from "#entities/harness/index.ts";
import type { HarnessId, Policy } from "#shared/contract/index.ts";

// A finding of L1, or a failed policy of L2 with the policy's id.
export type Item = { harness: HarnessId; problem: Problem; policy?: string };

export type CheckSettings = {
  harnesses: readonly HarnessId[];
  files: FileCheckSettings;
  policies: readonly Policy[];
  differences: boolean;
};

export type Checked = { project: Project; items: Item[]; inventories: Inventory[] };

// One finding whichever harness reported it, on whatever line it ends up.
export const itemId = ({ problem, policy }: Item): string => `${policy ?? ""}\0${findingId(problem)}`;

const policyItems = async (project: Project, inventory: Inventory, policies: readonly Policy[]) => {
  const harness = inventory.harness;
  const adapter = STATIC_ADAPTERS[harness];
  const covered = policies.filter((policy) => !policy.harnesses || policy.harnesses.includes(harness));
  if (!adapter || covered.length === 0) return [];
  const outcomes = await checkPolicies(covered, project, adapter.resolve(inventory, { cwd: "", files: [] }));
  return outcomes.flatMap(({ id, severity, failures }) =>
    failures.map((finding): Item => ({ harness, policy: id, problem: { ...finding, severity, path: "" } })),
  );
};

// L1 and L2 over the project, as `ctxray test --layer L1-L2` runs them.
export const checkProject = async (project: Project, settings: CheckSettings): Promise<Checked> => {
  const readable = settings.harnesses.filter((id) => STATIC_ADAPTERS[id]);
  const inventories = await Promise.all(
    readable.map((id) => STATIC_ADAPTERS[id]?.discover(project) as Promise<Inventory>),
  );
  const byHarness = Object.fromEntries(inventories.map((inventory) => [inventory.harness, inventory]));
  const unread = await checkReach(project, byHarness, { differences: settings.differences });
  const found = await Promise.all(
    inventories.map(async (inventory): Promise<Item[]> => {
      const harness = inventory.harness;
      const problems = await checkFiles(project, inventory, harness, settings.files, unread[harness] ?? []);
      return [
        ...problems.map((problem) => ({ harness, problem })),
        ...(await policyItems(project, inventory, settings.policies)),
      ];
    }),
  );
  return { project, items: found.flat(), inventories };
};
