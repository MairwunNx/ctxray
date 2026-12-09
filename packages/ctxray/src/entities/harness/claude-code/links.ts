import { realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Project } from "../project.ts";

// Claude Code reads a file once when symlinks give it several names (2.1.332 runs): a rule under the name of
// the real file, a command under the first of its names by path. Copies with the same text stay two files.
export const oncePerFile = async <T extends { path: string }>(
  project: Project,
  items: readonly T[],
  keep: "real" | "first",
): Promise<T[]> => {
  const reals = await Promise.all(
    items.map((item) =>
      realpath(join(project.root, item.path)).then(
        (real) => relative(project.root, real).split(sep).join("/"),
        () => item.path,
      ),
    ),
  );
  // The lowest rank wins: the real file first when it counts, then the path.
  const rank = (item: T, real: string) => `${keep === "real" && item.path === real ? 0 : 1}${item.path}`;
  const winner = new Map<string, T>();
  items.forEach((item, index) => {
    const real = reals[index] ?? item.path;
    const held = winner.get(real);
    if (held === undefined || rank(item, real) < rank(held, real)) winner.set(real, item);
  });
  return items.filter((item, index) => winner.get(reals[index] ?? item.path) === item);
};
