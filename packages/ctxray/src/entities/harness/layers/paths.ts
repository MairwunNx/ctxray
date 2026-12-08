import { realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";

// A file a symlink shows under two paths matches a glob by either: `.agents/skills/**` covers the skill that
// Claude Code reads as `.claude/skills/x/SKILL.md` through a link.
export type PathsOf = (path: string) => readonly string[];

export const matcher = (pathsOf: PathsOf) => (globs: readonly string[], path: string) =>
  pathsOf(path).some((one) => globs.some((glob) => new Bun.Glob(glob).match(one)));

// Every path of a file in the project: its own, and the one its real file has.
export const projectPaths =
  (root: string): PathsOf =>
  (path) => {
    try {
      const real = relative(root, realpathSync(join(root, path)))
        .split(sep)
        .join("/");
      return real === path || real.startsWith("..") ? [path] : [path, real];
    } catch {
      return [path];
    }
  };
