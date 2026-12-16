import type { HarnessId } from "#shared/contract/index.ts";

// Cursor CLI takes the skills of one folder under `skills/` for one skill, whatever their `name` says:
// `.claude/skills/x` and `.agents/skills/x` are one skill, `sub/x` is another. Which copy it lists comes
// from the order its walk meets the files on disk, so it differs between file systems (build 2026.12.10).
const SKILL_PATH = /^(?:(.*)\/)?\.[^/]+\/skills\/(.+)\/SKILL\.md$/;
export const folderOf = (path: string) => {
  const match = SKILL_PATH.exec(path);
  return match ? `${match[1] ?? ""}:${match[2]}` : path;
};

// What makes skills copies of one skill to a harness: their folder for Cursor CLI, their name for the rest.
// Of the copies L3 marks `oneOf`, the harness lists one.
export const copiesKeyOf =
  (harness: HarnessId) =>
  ({ name, path }: { name: string; path?: string | undefined }) =>
    harness === "cursor-cli" ? folderOf(path ?? "") : name;
