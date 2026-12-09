import { expect, test } from "bun:test";
import type { Inventory } from "../inventory.ts";
import { fingerprinted } from "./loadout.ts";

// Codex cuts AGENTS.md at its byte budget and decodes the cut lossily: a cut inside a character leaves
// �. Seen on Codex 0.175.0, whose request ended a 33,402-byte AGENTS.md at byte 32,768 in “Mo�”.
const head = Array.from(
  { length: 12 },
  (_, line) => `Line ${line} of the notes, long enough to tell them apart.\n`,
).join("");

test.each([
  ["after a whole character", "Mo’Bosses", 2],
  ["inside a curly quote", "Mo’Bosses", 3],
  ["inside a Cyrillic letter", "Мобоссы", 1],
  ["inside an emoji", "🐉 dragons", 2],
])("a file cut %s still counts as the start of the file", (_, tail, bytes) => {
  const file = `${head}${tail}\n`;
  const cut = Buffer.from(file)
    .subarray(0, Buffer.byteLength(head) + bytes)
    .toString();
  const inventory = { instructions: [{ path: "AGENTS.md", text: file }] } as unknown as Inventory;
  const found = fingerprinted({ component: "rules", id: "", text: cut }, inventory);
  expect(found.map((one) => one.id)).toEqual(["AGENTS.md"]);
});
