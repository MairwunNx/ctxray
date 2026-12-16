import nodePath from "node:path";

type PlatformPath = typeof nodePath.posix;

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
