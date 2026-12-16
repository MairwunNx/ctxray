import type { MessageKey } from "#shared/i18n/index.ts";
import type { Problem } from "../inventory.ts";

// One change to the project. Paths are from the root, with `/`. `chmod` adds the execute bit where the file can
// be read. `link` makes `path` a symlink to `target`, which is relative to the folder of `path`.
export type Edit =
  | { kind: "write"; path: string; bytes: Uint8Array }
  | { kind: "move"; from: string; to: string }
  | { kind: "chmod"; path: string }
  | { kind: "link"; path: string; target: string };

// The project as the fixes before this one left it. Read-only and synchronous, so a fixer is a pure function.
export type FileView = {
  bytes: (path: string) => Uint8Array | undefined;
  // UTF-8, a byte order mark kept as U+FEFF, so writing the text back changes nothing else.
  text: (path: string) => string | undefined;
  // Another file or folder holds this name in any letter case: macOS and Windows would take one for the other.
  taken: (path: string, except?: string) => boolean;
  // Every file under a folder.
  under: (dir: string) => string[];
  // The symlinked folder this path is or sits behind: a file written there lands in the link's target.
  linked: (path: string) => string | undefined;
};

export type Skip = { skip: MessageKey; params?: Problem["params"] };
export type FixResult = { edits: Edit[] } | Skip;

// A check's fix: a pure function from the finding and the files to edits. `reads` names the files it looks at
// beyond the finding's own, so they get read before it runs.
// `only` picks the findings of the check it fixes, the rest need someone who knows what the text means.
export type Fixer = {
  reads?: (problem: Problem) => string[];
  fix: (problem: Problem, files: FileView) => FixResult;
  only?: (problem: Problem) => boolean;
};

// Why a check has no fix: what it finds needs someone who knows what the text means, a decision of the team,
// a revoked key, or a deleted file.
export type NoFix = { manual: "meaning" | "decision" | "secret" | "deletion" };

export const NOTHING: FixResult = { edits: [] };

// Text as a fix reads it: UTF-8, invalid bytes replaced, a byte order mark kept as U+FEFF.
export const decodeText = (bytes: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

export const encodeText = (text: string): Uint8Array => new TextEncoder().encode(text);

export const writeText = (path: string, text: string): Edit => ({ kind: "write", path, bytes: encodeText(text) });

// The line ending a file uses, so an edit keeps CRLF files CRLF.
export const lineEnding = (text: string): string => (text.includes("\r\n") ? "\r\n" : "\n");

// One finding, whichever harness reported it: the same file and words, on whatever line it ends up.
export const findingId = ({ key, path, params }: Problem): string => {
  const { harness: _, ...rest } = params;
  return JSON.stringify([key, path, rest]);
};
