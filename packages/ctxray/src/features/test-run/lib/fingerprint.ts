import { dirname } from "node:path";
import type { Inventory, Project } from "#entities/harness/index.ts";

// What a recording ran against: a hash of each file the harness can load, by path. A skill counts with its
// whole folder, since the model reads its references/ and scripts/ as it goes.
export type Fingerprint = Record<string, string>;

const hashOf = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);

export const fingerprintOf = async (project: Project, inventory: Inventory): Promise<Fingerprint> => {
  const folders = inventory.skills.filter((skill) => skill.path !== "").map((skill) => `${dirname(skill.path)}/`);
  const paths = new Set([
    ...inventory.instructions.flatMap((instruction) => [instruction.path, ...instruction.imports]),
    ...project.files.filter((file) => folders.some((folder) => file.startsWith(folder))),
    ...inventory.commands.map((command) => command.path),
    ...inventory.mcp.map((server) => server.path),
  ]);
  const sorted = [...paths].filter((path) => path !== "").sort();
  const texts = await project.readAll(sorted);
  return Object.fromEntries(sorted.flatMap((path, at) => (texts[at] === undefined ? [] : [[path, hashOf(texts[at])]])));
};

// The files whose text differs between the recording and now, added and removed ones too.
export const changedSince = (recorded: Fingerprint, now: Fingerprint): string[] =>
  [...new Set([...Object.keys(recorded), ...Object.keys(now)])].filter((path) => recorded[path] !== now[path]).sort();
