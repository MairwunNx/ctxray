import type {
  HarnessId,
  LimitsInput,
  LintConfig,
  LintLevel,
  LintRule,
  ResolvedLimits,
} from "#shared/contract/index.ts";
import { mergeLimits, resolveLimits } from "#shared/contract/index.ts";
import type { MessageKey } from "#shared/i18n/index.ts";
import type { Problem } from "../inventory.ts";
import { MCP_FILE_KEYS } from "../mcp-file.ts";
import type { Project } from "../project.ts";
import { matcher, type PathsOf, projectPaths } from "./paths.ts";

// The check behind each finding. A check can word its findings several ways, like the three glob problems.
const RULES: Partial<Record<MessageKey, LintRule>> = {
  "lint.frontmatter": "frontmatter",
  "lint.looseFrontmatter": "loose-frontmatter",
  "lint.ruleField": "rule-field",
  "lint.alwaysApplyText": "rule-field",
  "lint.tooLarge": "too-large",
  "lint.importMissing": "import-missing",
  "lint.importDepth": "import-depth",
  "lint.shadowedCommand": "shadowed-command",
  "lint.noDescription": "no-description",
  "lint.longDescription": "long-description",
  "lint.listingNames": "skill-listing",
  "lint.listingCut": "skill-listing",
  "lint.listingOmitted": "skill-listing",
  "lint.badJson": "bad-json",
  ...Object.fromEntries(MCP_FILE_KEYS.map((key) => [key, "bad-json"])),
  "lint.badToml": "bad-toml",
  "lint.mcpTransport": "mcp-transport",
  "lint.mcpTransportFile": "mcp-transport",
  "lint.mcpTransportOpencode": "mcp-transport",
  "lint.mcpEntryOpencode": "mcp-transport",
  "lint.empty": "empty-file",
  "lint.shadowed": "shadowed-file",
  "lint.skillField": "skill-field",
  "lint.budget": "codex-budget",
  "lint.overBudget": "codex-budget",
  "lint.globEmpty": "bad-glob",
  "lint.globUnbalanced": "bad-glob",
  "lint.globOutside": "bad-glob",
  "lint.skillName": "skill-name",
  "lint.skillFolderName": "skill-folder-name",
  "lint.duplicateSkillHidden": "duplicate-skill",
  "lint.duplicateSkillTwice": "duplicate-skill",
  "lint.duplicateSkillHiddenIn": "duplicate-skill",
  "lint.duplicateSkillRandom": "duplicate-skill",
  "lint.duplicateSkillFolderRandom": "duplicate-skill",
  "lint.duplicateText": "duplicate-text",
  "lint.duplicateLink": "duplicate-text",
  "lint.brokenLink": "broken-link",
  "lint.misnamed": "misnamed-file",
  "lint.letterCase": "letter-case",
  "lint.absolutePath": "absolute-path",
  "lint.byteOrderMark": "byte-order-mark",
  "lint.frontmatterTab": "frontmatter",
  "lint.ignoredFile": "not-shared",
  "lint.uncommittedFile": "not-shared",
  "lint.ignoredFolder": "not-shared",
  "lint.outsideLink": "not-shared",
  "lint.brokenSymlink": "broken-symlink",
  "lint.secret": "secret",
  "lint.personalData": "personal-data",
  "lint.hiddenBidi": "hidden-text",
  "lint.hiddenTags": "hidden-text",
  "lint.hiddenText": "hidden-text",
  "lint.unknownField": "unknown-field",
  "lint.legacyCursorrules": "legacy-cursorrules",
  "lint.builtinHidden": "builtin-command",
  "lint.builtinWins": "builtin-command",
  "lint.builtinRenamed": "builtin-command",
  "lint.builtinClash": "builtin-command",
  "lint.hookMissing": "hook-script",
  "lint.hookNotExecutable": "hook-script",
  "lint.mcpMissing": "mcp-command",
  "lint.mcpNotExecutable": "mcp-command",
  "lint.mcpNameInvalid": "mcp-name",
  "lint.mcpNameClash": "mcp-name",
  "lint.mcpNameMerged": "mcp-name",
  "lint.mcpNameUnderscore": "mcp-name",
  "lint.mcpConfigCursor": "mcp-config",
  "lint.mcpConfigType": "mcp-config",
  "lint.mcpConfigUrl": "mcp-config",
  "lint.mcpConfigKey": "mcp-config",
  "lint.mcpConfigOpencode": "mcp-config",
  "lint.mcpDroppedOpencode": "mcp-config",
  "lint.utf16": "encoding",
  "lint.notUtf8": "encoding",
  "lint.shortDescription": "short-description",
  "lint.similarDescriptions": "similar-descriptions",
  "lint.htmlComment": "html-comment",
  "lint.htmlCommentInline": "html-comment",
  "resolve.deadRule": "dead-rule",
  "resolve.deadPattern": "dead-rule",
  "size.lines": "size",
  "size.chars": "size",
  "size.tokens": "size",
  "reach.nowhere": "unread",
  "reach.nowhereSkills": "unread",
  "reach.copilotSkills": "unread",
  "reach.tooDeepSkills": "skill-depth",
  "reach.otherHarness": "other-harness",
  "reach.otherHarnessSkills": "other-harness",
  "reach.otherHarnesses": "other-harness",
  "reach.otherHarnessesSkills": "other-harness",
  "reach.differs": "harness-differences",
  "reach.differsSkills": "harness-differences",
  "reach.differsMany": "harness-differences",
  "reach.differsManySkills": "harness-differences",
};

export const ruleOf = (key: MessageKey): LintRule | undefined => RULES[key];

const overridesFor = (lint: LintConfig, path: string, harness: HarnessId, pathsOf: PathsOf) =>
  (lint.overrides ?? []).filter(
    (override) =>
      (!override.harnesses || override.harnesses.includes(harness)) && matcher(pathsOf)(override.include, path),
  );

// The size limits of one file: the project's, with every override that covers it on top, the last one winning.
export const limitsFor = (
  lint: LintConfig,
  base: LimitsInput | undefined,
  harness: HarnessId,
  pathsOf: PathsOf = (path) => [path],
) => {
  const cache = new Map<string, ResolvedLimits>();
  return (path: string): ResolvedLimits => {
    const applied = overridesFor(lint, path, harness, pathsOf).filter((override) => override.limits);
    const key = applied.map((override) => (lint.overrides ?? []).indexOf(override)).join(",");
    const known = cache.get(key);
    if (known) return known;
    const resolved = resolveLimits(applied.reduce((limits, override) => mergeLimits(limits, override.limits), base));
    cache.set(key, resolved);
    return resolved;
  };
};

// `<!-- ctxray-ignore -->` silences every check on the file, `<!-- ctxray-ignore broken-link, size: why -->` some.
const SUPPRESSION = /<!--\s*ctxray-ignore(?:\s+([\w\s,-]+?))?\s*(?::[^>]*)?-->/g;

const suppressedIn = (text: string): Set<string> | "all" | undefined => {
  const named = new Set<string>();
  for (const match of text.matchAll(SUPPRESSION)) {
    if (match[1] === undefined) return "all";
    for (const rule of match[1].split(/[\s,]+/)) if (rule !== "") named.add(rule);
  }
  return named.size > 0 ? named : undefined;
};

const levelOf = (setting: LintLevel | { level: LintLevel } | undefined) =>
  typeof setting === "object" ? setting.level : setting;

// The config over the findings: ignored files and suppressed checks drop out, every level set in `rules` and
// in the overrides that cover the file applies, the last one winning, and errorOnWarnings makes warnings fail.
export const applyLintConfig = async (
  problems: readonly Problem[],
  project: Project,
  lint: LintConfig,
  harness: HarnessId,
  pathsOf: PathsOf = projectPaths(project.root),
): Promise<Problem[]> => {
  const matches = matcher(pathsOf);
  const texts = new Map<string, ReturnType<typeof suppressedIn>>();
  const suppressed = async (path: string) => {
    if (!texts.has(path)) texts.set(path, suppressedIn((await project.read(path).catch(() => undefined)) ?? ""));
    return texts.get(path);
  };
  // The level a finding gets at `path`, or undefined when the config drops it there.
  const levelAt = async (found: Problem, path: string) => {
    const rule = ruleOf(found.key);
    if (lint.ignore && matches(lint.ignore, path)) return undefined;
    if (rule === undefined) return found.severity;
    const silenced = await suppressed(path);
    if (silenced === "all" || silenced?.has(rule)) return undefined;
    const levels = [lint.rules?.[rule], ...overridesFor(lint, path, harness, pathsOf).map((one) => one.rules?.[rule])];
    const level = levels.map(levelOf).findLast((one) => one !== undefined) ?? found.severity;
    return level === "off" ? undefined : level;
  };
  const kept: Problem[] = [];
  for (const { members, ...found } of problems) {
    // A finding about a folder of skills counts each skill on its own: `.agents/skills/capsa*/**` covers some.
    const levels = members && (await Promise.all(members.map((path) => levelAt(found, path))));
    const left = members?.filter((_, index) => levels?.[index] !== undefined);
    if (left?.length === 0) continue;
    const level = await levelAt(found, found.path);
    if (level === undefined) continue;
    const params = left === undefined ? found.params : { ...found.params, count: left.length };
    const severity = lint.errorOnWarnings && level === "warning" ? "error" : level;
    kept.push({ ...found, params, severity, ...(left ? { members: left } : {}) });
  }
  return kept;
};
