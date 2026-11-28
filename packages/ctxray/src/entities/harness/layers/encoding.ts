import { join } from "node:path";
import { inParallel } from "#shared/infra/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { configReadersOf } from "../locations.ts";
import { PROFILES } from "../profiles.ts";
import type { Project } from "../project.ts";

export type Encoding = { kind: "utf16"; bom: boolean } | { kind: "invalid"; offset: number } | undefined;

// The offset of the first byte that breaks UTF-8, or -1.
const invalidAt = (bytes: Uint8Array) => {
  for (let index = 0; index < bytes.length; ) {
    const byte = bytes[index] ?? 0;
    const size =
      byte < 0x80
        ? 1
        : byte >> 5 === 0b110 && byte >= 0xc2
          ? 2
          : byte >> 4 === 0b1110
            ? 3
            : byte >> 3 === 0b11110 && byte <= 0xf4
              ? 4
              : 0;
    if (size === 0 || index + size > bytes.length) return index;
    for (let next = 1; next < size; next++) if (((bytes[index + next] ?? 0) & 0xc0) !== 0x80) return index;
    index += size;
  }
  return -1;
};

// UTF-16 by its byte order mark, or by the zero bytes every other byte of ASCII text holds without one.
export const encodingOf = (bytes: Uint8Array): Encoding => {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
    return { kind: "utf16", bom: true };
  const head = bytes.subarray(0, 1024);
  const zeros = head.filter((byte) => byte === 0).length;
  if (head.length >= 4 && zeros * 4 >= head.length) return { kind: "utf16", bom: false };
  const offset = invalidAt(bytes);
  return offset === -1 ? undefined : { kind: "invalid", offset };
};

const lineAt = (bytes: Uint8Array, offset: number) =>
  bytes.subarray(0, offset).filter((byte) => byte === 0x0a).length + 1;

// `encoding`: a file the harness reads that isn't UTF-8. Claude Code, Codex, Gemini CLI, and OpenCode send UTF-16
// to the model as letters with zero bytes between them, and Cursor CLI reads it only with a byte order mark
// (spike on the mock model, 2026-11-28). A broken UTF-8 byte reaches the model as a replacement character.
export const encodings = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const paths = [
    ...new Set([
      ...inventory.instructions.map((file) => file.path),
      ...inventory.skills.map((skill) => skill.path),
      ...inventory.commands.map((command) => command.path),
      ...project.files.filter((path) => configReadersOf(path).includes(inventory.harness)),
    ]),
  ];
  const harness = PROFILES[inventory.harness].title;
  const found = await inParallel(paths, async (path) => {
    const bytes = await Bun.file(join(project.root, path))
      .bytes()
      .catch(() => undefined);
    const encoding = bytes && encodingOf(bytes);
    if (!bytes || !encoding) return [];
    if (encoding.kind === "invalid")
      return [problem("lint.notUtf8", "error", path, { harness }, lineAt(bytes, encoding.offset))];
    if (encoding.bom && inventory.harness === "cursor-cli") return [];
    return [problem("lint.utf16", "error", path, { harness })];
  });
  return found.flat();
};
