import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { inParallel } from "#shared/infra/index.ts";
import { type Fixer, lineEnding, NOTHING, writeText } from "../fix/model.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { dirOf, type Project } from "../project.ts";

const normalOf = (text: string) => text.replace(/\s+/g, " ").trim();

// Two instruction files with the same text cost tokens twice and drift apart on the next edit. A symlink and
// its target are one file, the way AGENTS.md → CLAUDE.md gives each harness its name for it. Not to Cursor CLI's
// rules: a `.mdc` linked to another loads twice (2026.12.04 runs).
export const duplicateText = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const seen = new Map<string, { path: string; real: string }>();
  const reals = await inParallel(inventory.instructions, ({ path }) =>
    realpath(join(project.root, path)).catch(() => path),
  );
  return inventory.instructions.flatMap(({ path, text }, index) => {
    const normal = normalOf(text);
    if (normal === "") return [];
    const first = seen.get(normal);
    if (first === undefined) {
      seen.set(normal, { path, real: reals[index] ?? path });
      return [];
    }
    if (first.real !== reals[index]) return [problem("lint.duplicateText", "warning", path, { other: first.path })];
    if (inventory.harness !== "cursor-cli" || inventory.instructions[index]?.kind !== "rule") return [];
    const [link, other] = reals[index] === join(project.root, path) ? [first.path, path] : [path, first.path];
    return [problem("lint.duplicateLink", "warning", link, { other, harness: "Cursor CLI" })];
  });
};

// `duplicate-text`: a CLAUDE.md with the text of the AGENTS.md beside it imports that file instead, as Claude
// Code reads it. Other pairs need you to pick the file that keeps the text.
export const fixDuplicateText: Fixer = {
  reads: ({ params }) => [String(params["other"])],
  fix: ({ key, path, params }, files) => {
    // A link the harness loads beside its target: deleting it is your call.
    if (key === "lint.duplicateLink") return { skip: "fix.manual.deletion" };
    const pair = [path, String(params["other"])];
    const claude = pair.find((one) => /(?:^|\/)CLAUDE\.md$/.test(one));
    const agents = pair.find((one) => /(?:^|\/)AGENTS\.md$/.test(one));
    if (claude === undefined || agents === undefined || dirOf(claude) !== dirOf(agents)) {
      return { skip: "fix.duplicatePair" };
    }
    const [text, other] = [files.text(claude), files.text(agents)];
    if (text === undefined || other === undefined || normalOf(text) !== normalOf(other)) return NOTHING;
    return { edits: [writeText(claude, `@AGENTS.md${lineEnding(text)}`)] };
  },
};
