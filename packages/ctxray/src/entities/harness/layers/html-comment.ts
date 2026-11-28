import { htmlComments } from "#shared/markdown/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { PROFILES } from "../profiles.ts";
import type { Project } from "../project.ts";

const IGNORE = /^<!--\s*ctxray-ignore\b/;

// `html-comment`: a note for the people who edit an instruction file that the model reads as well. Claude Code
// drops a comment that stands as its own block and keeps one inside a line; Codex, Gemini CLI, OpenCode, and
// Cursor CLI send every comment as it is (spike on the mock model, 2026-11-28). ctxray's own `ctxray-ignore`
// comments stay out: they're instructions for ctxray.
export const htmlCommentsIn = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const paths = [...new Set(inventory.instructions.map((file) => file.path))];
  const texts = await project.readAll(paths);
  const harness = PROFILES[inventory.harness].title;
  const dropsBlocks = inventory.harness === "claude-code";
  return paths.flatMap((path, index) =>
    htmlComments(texts[index] ?? "")
      .filter(({ text, block }) => !IGNORE.test(text.trim()) && !(dropsBlocks && block))
      .map(({ line }) =>
        problem(dropsBlocks ? "lint.htmlCommentInline" : "lint.htmlComment", "info", path, { harness }, line),
      ),
  );
};
