import { posix } from "node:path";
import { decodeText, type Edit, type FileView } from "./model.ts";

// Where a path ends up after the moves, a folder's files with their folder.
export const movedPath = (path: string, moves: readonly { from: string; to: string }[]): string =>
  moves.reduce(
    (current, { from, to }) =>
      current === from ? to : current.startsWith(`${from}/`) ? to + current.slice(from.length) : current,
    path,
  );

export type Overlay = FileView & { apply: (edit: Edit) => void };

// The project in memory: the files read so far and the list of every file, with each edit applied in turn.
export const createOverlay = (
  files: readonly string[],
  contents: ReadonlyMap<string, Uint8Array>,
  folderLinks: readonly string[] = [],
): Overlay => {
  let list = [...files];
  const links = [...folderLinks];
  const bytes = new Map(contents);
  const isUnder = (path: string, dir: string) => path.startsWith(`${dir}/`);
  const lower = (path: string) => path.toLowerCase();
  return {
    bytes: (path) => bytes.get(path),
    text: (path) => {
      const found = bytes.get(path);
      return found === undefined ? undefined : decodeText(found);
    },
    taken: (path, except) =>
      list.some(
        (file) =>
          !(except !== undefined && (file === except || isUnder(file, except))) &&
          (lower(file) === lower(path) || lower(file).startsWith(`${lower(path)}/`)),
      ),
    under: (dir) => list.filter((file) => isUnder(file, dir)),
    linked: (path) => links.find((link) => path === link || isUnder(path, link)),
    apply: (edit) => {
      if (edit.kind === "write") {
        bytes.set(edit.path, edit.bytes);
        if (!list.includes(edit.path)) list.push(edit.path);
      } else if (edit.kind === "link") {
        // The link shows the files behind it under its own path, a file's text too.
        const target = posix.join(posix.dirname(edit.path), edit.target);
        const shown = list.filter((file) => file === target || isUnder(file, target));
        const paths = shown.length > 0 ? shown : [target];
        if (shown.some((file) => file !== target)) links.push(edit.path);
        for (const file of paths) {
          const path = edit.path + file.slice(target.length);
          const content = bytes.get(file);
          if (content !== undefined) bytes.set(path, content);
          if (!list.includes(path)) list.push(path);
        }
      } else if (edit.kind === "move") {
        const moves = [edit];
        list = list.map((file) => movedPath(file, moves));
        for (const [path, content] of [...bytes]) {
          const to = movedPath(path, moves);
          if (to === path) continue;
          bytes.delete(path);
          bytes.set(to, content);
        }
      }
    },
  };
};
