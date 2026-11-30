import { isGlob } from "#shared/glob/index.ts";
import { fail } from "./failure.ts";
import { spread } from "./rules.ts";

export type FilesRequest = {
  files?: string | readonly string[]; // paths or globs, relative to the project root
  except?: string | readonly string[]; // paths or globs a glob leaves out
  sample?: number; // at most this many of the files a glob matches, spread evenly: 1000 by default
};

// A resolve takes about half a millisecond: 1000 files stay under a second, a monorepo's 70,000 wouldn't.
const SAMPLE = 1000;

const listOf = (value: string | readonly string[] | undefined): readonly string[] =>
  value === undefined ? [] : typeof value === "string" ? [value] : value;

const matches = (pattern: string, file: string) =>
  isGlob(pattern) ? new Bun.Glob(pattern).match(file) : file === pattern;

// A list of files is one read of them all. A glob is every file it matches, each on its own: a check on the
// loadout then has to hold for every one of them.
export const expandFiles = (projectFiles: readonly string[], request: FilesRequest) => {
  const wanted = listOf(request.files);
  const except = listOf(request.except);
  if (!wanted.some(isGlob)) return { files: wanted, each: false, matched: wanted.length };
  const files = projectFiles
    .toSorted()
    .filter(
      (file) => wanted.some((pattern) => matches(pattern, file)) && !except.some((pattern) => matches(pattern, file)),
    );
  if (files.length === 0) fail("resolve.noFiles", { pattern: wanted.join(", ") });
  return { files: spread(files, request.sample ?? SAMPLE), each: true, matched: files.length };
};
