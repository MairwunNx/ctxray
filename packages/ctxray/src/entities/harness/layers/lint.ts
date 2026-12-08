import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_LIMITS, MEASURES, type Measure, type ResolvedLimits, type SizeKind } from "#shared/contract/index.ts";
import { type GlobProblem, globProblem } from "#shared/glob/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import { inParallel } from "#shared/infra/index.ts";
import { findCodePaths, findLinks } from "#shared/markdown/index.ts";
import { createRedactor, type Redactor } from "#shared/redact/index.ts";
import { countTokens } from "#shared/tokens/index.ts";
import { type Inventory, type Problem, problem } from "../inventory.ts";
import { dirOf, joinPath, type Project } from "../project.ts";
import { builtinCommands } from "./builtin-command.ts";
import { descriptions } from "./descriptions.ts";
import { duplicateText } from "./duplicate-text.ts";
import { encodings } from "./encoding.ts";
import { hiddenText } from "./hidden-text.ts";
import { hookScripts } from "./hook-script.ts";
import { htmlCommentsIn } from "./html-comment.ts";
import { mcpCommands } from "./mcp-command.ts";
import { absolutePaths } from "./portable.ts";
import { secretsIn } from "./secrets.ts";
import { skillNames } from "./skill-names.ts";
import { unknownFields } from "./unknown-field.ts";

const GLOB_KEYS: Record<GlobProblem, MessageKey> = {
  empty: "lint.globEmpty",
  unbalanced: "lint.globUnbalanced",
  outside: "lint.globOutside",
};

const badGlobs = (inventory: Inventory): Problem[] =>
  [...inventory.instructions, ...inventory.skills].flatMap(({ path, globs }) =>
    (globs ?? []).flatMap((pattern) => {
      const reason = globProblem(pattern);
      return reason === undefined ? [] : [problem(GLOB_KEYS[reason], "error", path, { pattern })];
    }),
  );

// The size limits of one file: lint overrides can give folders limits of their own.
export type LimitsOf = (path: string) => ResolvedLimits;

const measureOf: Record<Measure, (text: string) => number> = {
  lines: (text) => text.split("\n").length,
  chars: (text) => text.length,
  tokens: (text) => countTokens(text),
};

// The configured size limits: an error over the hard limit, else a warning over the soft one.
const oversized = (inventory: Inventory, limitsOf: LimitsOf): Problem[] => {
  const items: { kind: SizeKind; path: string; text: string }[] = [
    ...inventory.skills.map(({ path, body }) => ({ kind: "skill" as const, path, text: body })),
    ...inventory.commands.map(({ path, body }) => ({ kind: "command" as const, path, text: body })),
    ...inventory.instructions.map(({ path, text }) => ({ kind: "instruction" as const, path, text })),
  ];
  return items.flatMap(({ kind, path, text }) =>
    MEASURES.flatMap((measure) => {
      const { warning, error } = limitsOf(path)[kind][measure];
      if (warning === undefined && error === undefined) return [];
      const size = measureOf[measure](text);
      if (error !== undefined && size > error)
        return [problem(`size.${measure}`, "error", path, { count: size, limit: error })];
      if (warning !== undefined && size > warning) {
        return [problem(`size.${measure}`, "warning", path, { count: size, limit: warning })];
      }
      return [];
    }),
  );
};

type Document = { path: string; text: string; skill?: boolean };

const documents = (inventory: Inventory): Document[] => [
  ...inventory.instructions.map(({ path, text }) => ({ path, text })),
  ...inventory.skills.map(({ path, body }) => ({ path, text: body, skill: true })),
  ...inventory.commands.map(({ path, body }) => ({ path, text: body })),
];

// A skill also names its own files in backticks: `references/kotlin.md` has to ship with it like a link.
const referencesOf = ({ text, skill }: Document) => {
  const links = findLinks(text);
  const seen = new Set(links.map(({ target, line }) => `${line} ${target}`));
  const named = skill
    ? findCodePaths(text)
        .filter(({ target, line }) => !seen.has(`${line} ${target}`))
        .map((path) => ({ ...path, code: true }))
    : [];
  return [...links, ...named];
};

// A path in backticks may name another skill's file: “load the `capsa` skill, then read `references/kotlin.md`”.
// It counts when any skill of the project ships it, a link only when it leads somewhere from its own file.
const linksOf = async (project: Project, document: Document, skillDirs: readonly string[]): Promise<Problem[]> => {
  const dirs = new Set(project.dirs);
  // A path in backticks belongs to the skill only when the skill ships its folder: `scripts/deploy.py` beside a
  // skill without scripts/ names a file of some other project.
  const own = (link: { target: string; path: string }) =>
    !("code" in link) || link.target.startsWith("./") || dirs.has(dirOf(link.path));
  const candidates = referencesOf(document)
    .map((link) => ({ ...link, path: joinPath(dirOf(document.path), link.target) }))
    .filter((link) => !link.path.startsWith("../") && own(link));
  const somewhere = async (link: (typeof candidates)[number]) =>
    (await project.exists(link.path)) ||
    ("code" in link &&
      (await inParallel(skillDirs, (dir) => project.exists(joinPath(dir, link.target)))).some(Boolean));
  const [read, present] = await Promise.all([project.read(document.path), inParallel(candidates, somewhere)]);
  // A body starts after the frontmatter, so its line numbers shift by the frontmatter's lines.
  const offset = Math.max(read === undefined ? 0 : read.split("\n").length - document.text.split("\n").length, 0);
  return candidates
    .filter((_, index) => !present[index])
    .map(({ target, line }) => problem("lint.brokenLink", "warning", document.path, { target }, line + offset));
};

const brokenLinks = async (project: Project, inventory: Inventory): Promise<Problem[]> => {
  const skillDirs = inventory.skills.filter((skill) => skill.path !== "").map((skill) => dirOf(skill.path));
  return (await inParallel(documents(inventory), (document) => linksOf(project, document, skillDirs))).flat();
};

// L1: the files are valid. Everything here reads files only and never needs the harness.
export const lint = async (
  project: Project,
  inventory: Inventory,
  limitsOf: LimitsOf = () => DEFAULT_LIMITS,
  redactor: Redactor = createRedactor(),
): Promise<Problem[]> => [
  ...inventory.problems,
  ...badGlobs(inventory),
  ...(await skillNames(project, inventory)),
  ...(await duplicateText(project, inventory)),
  ...oversized(inventory, limitsOf),
  ...(await brokenLinks(project, inventory)),
  ...(await absolutePaths(project, inventory)),
  ...(await secretsIn(project, inventory, redactor)),
  ...(await hiddenText(project, inventory)),
  ...(await unknownFields(project, inventory)),
  ...builtinCommands(inventory),
  ...(await hookScripts(project, inventory)),
  ...(await mcpCommands(project, inventory)),
  ...(await encodings(project, inventory)),
  ...descriptions(inventory),
  ...(await htmlCommentsIn(project, inventory)),
];
