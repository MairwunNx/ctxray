import { realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Project } from "./project.ts";

// The file behind each path, from the root with `/`: a symlink gives its target, any other path itself. A link
// out of the project gives a path that starts with `..`.
export const realPathsOf = (project: Project, paths: readonly string[]): Promise<string[]> =>
  Promise.all(
    paths.map((path) =>
      realpath(join(project.root, path)).then(
        (real) => relative(project.root, real).split(sep).join("/"),
        () => path,
      ),
    ),
  );
