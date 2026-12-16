import type { LintRule } from "#shared/contract/index.ts";
import { fixRuleField } from "../claude-code/instructions.ts";
import { fixLegacyCursorrules } from "../cursor/discover.ts";
import { fixAlwaysApply } from "../cursor/frontmatter.ts";
import { fixDuplicateText } from "../layers/duplicate-text.ts";
import { fixEncoding } from "../layers/encoding.ts";
import { fixHiddenText } from "../layers/hidden-text.ts";
import { fixHookScript } from "../layers/hook-script.ts";
import { fixMcpCommand } from "../layers/mcp-command.ts";
import { fixNearMiss } from "../layers/near-miss.ts";
import { fixHarnessDifferences, fixSkillDepth, fixUnread } from "../layers/reach-fix.ts";
import { fixUnknownField } from "../layers/unknown-field.ts";
import { fixByteOrderMark, fixLooseFrontmatter } from "../skill-file.ts";
import type { Fixer, NoFix } from "./model.ts";

const MEANING: NoFix = { manual: "meaning" };
const DECISION: NoFix = { manual: "decision" };

// `rule-field` words two findings: a Claude Code rule's field and Cursor's quoted `alwaysApply`.
const fixRuleFields: Fixer = {
  fix: (problem, files) =>
    problem.key === "lint.alwaysApplyText" ? fixAlwaysApply.fix(problem, files) : fixRuleField.fix(problem, files),
};

// Every check, with its fix or the reason it has none. The fixes live beside their checks: a new check fails
// typecheck here until it says which it is.
export const FIXERS: Record<LintRule, Fixer | NoFix> = {
  "byte-order-mark": fixByteOrderMark,
  encoding: fixEncoding,
  "hidden-text": fixHiddenText,
  "letter-case": fixNearMiss,
  "misnamed-file": fixNearMiss,
  "unknown-field": fixUnknownField,
  "rule-field": fixRuleFields,
  "loose-frontmatter": fixLooseFrontmatter,
  "legacy-cursorrules": fixLegacyCursorrules,
  "hook-script": fixHookScript,
  "mcp-command": fixMcpCommand,
  "duplicate-text": fixDuplicateText,
  // Renaming a skill or its folder breaks what calls it by name: the team picks which one changes.
  "skill-name": DECISION,
  "skill-folder-name": DECISION,
  "not-shared": DECISION,
  "other-harness": DECISION,
  "harness-differences": fixHarnessDifferences,
  "skill-depth": fixSkillDepth,
  "builtin-command": DECISION,
  // Permissions, hooks, and prompts name a server: the team picks its new name.
  "mcp-name": DECISION,
  "shadowed-command": DECISION,
  "duplicate-skill": DECISION,
  secret: { manual: "secret" },
  "personal-data": { manual: "secret" },
  "broken-symlink": { manual: "deletion" },
  "empty-file": { manual: "deletion" },
  frontmatter: MEANING,
  "too-large": MEANING,
  "import-missing": MEANING,
  "import-depth": MEANING,
  "no-description": MEANING,
  "long-description": MEANING,
  "skill-listing": MEANING,
  "bad-json": MEANING,
  "bad-toml": MEANING,
  "mcp-transport": MEANING,
  "mcp-config": MEANING,
  "shadowed-file": MEANING,
  "skill-field": MEANING,
  "codex-budget": MEANING,
  "bad-glob": MEANING,
  "broken-link": MEANING,
  "absolute-path": MEANING,
  "short-description": MEANING,
  "similar-descriptions": MEANING,
  "html-comment": MEANING,
  "dead-rule": MEANING,
  size: MEANING,
  unread: fixUnread,
};
