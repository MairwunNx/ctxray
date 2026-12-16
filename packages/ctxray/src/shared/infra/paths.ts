import { readlink, stat, symlink } from "node:fs/promises";
import nodePath from "node:path";

// What insideWith needs of node:path or its posix and win32 halves, spelled out: the npm package's types then
// don't need @types/node.
type PlatformPath = { isAbsolute(path: string): boolean; relative(from: string, to: string): string; sep: string };

// `path` relative to `dir`, with `/`, when it lies inside `dir`, else undefined. Windows paths come with `\`, and
// harnesses there also write `C:/Users/…`: `relative` reads both and ignores the case of the drive.
export const insideWith =
  (paths: PlatformPath) =>
  (dir: string, path: string): string | undefined => {
    const rel = paths.relative(dir, path);
    if (rel === "" || rel === ".." || rel.startsWith(`..${paths.sep}`) || paths.isAbsolute(rel)) return undefined;
    return rel.split(paths.sep).join("/");
  };

export const inside = insideWith(nodePath);

// Where a symlink points, with `/` on Windows too: Windows hands it back with its own separator.
export const linkTarget = async (path: string) => {
  const target = await readlink(path);
  return nodePath.sep === "\\" ? target.replaceAll("\\", "/") : target;
};

// A link of the kind its target is: Windows keeps links to folders and to files apart, and a link of the wrong
// kind reads as nothing. Elsewhere the type is ignored.
export const linkLike = async (source: string, target: string, path: string) => {
  const folder = await stat(source).then(
    (found) => found.isDirectory(),
    () => false,
  );
  await symlink(target, path, folder ? "dir" : "file");
};

// A path as a message shows it: relative to `near` inside it, `~/…` under the home folder, `/` between folders on
// every system. Anywhere else it stays as it is.
export const shownPath = (path: string, { near, home }: { near?: string | undefined; home?: string | undefined }) => {
  const nearby = near === undefined ? undefined : inside(near, path);
  if (nearby !== undefined) return nearby;
  if (!home) return path;
  if (nodePath.resolve(path) === nodePath.resolve(home)) return "~";
  const homely = inside(home, path);
  return homely === undefined ? path : `~/${homely}`;
};

// `relative` with `/` on every system: a path a report or a test ID carries reads the same on Windows and Linux.
export const relativePosix = (from: string, to: string) => nodePath.relative(from, to).split(nodePath.sep).join("/");
