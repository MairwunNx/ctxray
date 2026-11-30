import type { MessageKey } from "#shared/i18n/index.ts";
import { type Fixer, NOTHING, writeText } from "../fix/model.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { configReadersOf } from "../locations.ts";
import type { Project } from "../project.ts";
import { findHidden, type HiddenKind, withoutHidden } from "./hidden-chars.ts";

const KEYS: Record<HiddenKind, [MessageKey, Problem["severity"]]> = {
  bidi: ["lint.hiddenBidi", "error"],
  tags: ["lint.hiddenTags", "error"],
  invisible: ["lint.hiddenText", "warning"],
};

// `hidden-text`: the characters the finding names come out of its line, and nothing else.
export const fixHiddenText: Fixer = {
  fix: ({ key, path, line }, files) => {
    const kind = (Object.keys(KEYS) as HiddenKind[]).find((one) => KEYS[one][0] === key);
    const text = files.text(path);
    if (kind === undefined || text === undefined || line === undefined) return NOTHING;
    const fixed = withoutHidden(text, line, kind);
    return fixed === text ? NOTHING : { edits: [writeText(path, fixed)] };
  },
};

// `hidden-text`: what the model reads and a reviewer can't see, in every file the harness reads.
export const hiddenText = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const paths = [
    ...new Set([
      ...inventory.instructions.map((file) => file.path),
      ...inventory.skills.map((skill) => skill.path),
      ...inventory.commands.map((command) => command.path),
      ...project.files.filter((path) => configReadersOf(path).includes(inventory.harness)),
    ]),
  ];
  const texts = await project.readAll(paths);
  return paths.flatMap((path, index) =>
    findHidden(texts[index] ?? "").map(({ line, kind, codes, text }) => {
      const [key, severity] = KEYS[kind];
      return problem(key, severity, path, { codes, ...(text === undefined ? {} : { text }) }, line);
    }),
  );
};
