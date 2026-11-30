import type { LintRule } from "#shared/contract/index.ts";

const SIZE =
  "Bring the file under the limit the message names, with a margin of about 10%. First cut what repeats, then " +
  "move reference material (long examples, tables, API lists) into files that load when needed, with a pointer " +
  "that says when to read them. Every requirement stays reachable.";

const LINK =
  "Find the file that was meant: it may have moved or changed its name. Point the import or link at it. When no " +
  "such file exists, turn the import or link into plain text and keep the words around it. Never create the " +
  "missing file with made-up content.";

const DESCRIBE =
  "Write what the skill does and when to use it, at least four words and 20 characters, and within the length " +
  "the listing keeps. Use the words a user would say when they need it. Read the body of SKILL.md first.";

const SYNTAX = "Fix only the syntax at the position the message names. Every key and value stays as it is.";

// What the prompt says under a finding of each check a model may fix, in the model's language. A config can put
// its own text in place of any of them.
export const HINTS: Partial<Record<LintRule, string>> = {
  "too-large": SIZE,
  size: SIZE,
  "codex-budget": `${SIZE} The limit counts every AGENTS.md on the way to the folder: shorten the biggest one first.`,
  "long-description":
    "Bring the description under the limit the message names. Keep what the skill does and when to use it in the " +
    "description, move the rest into the body of SKILL.md.",
  "short-description": DESCRIBE,
  "no-description": DESCRIBE,
  "similar-descriptions":
    "Read both skills. Rewrite both descriptions so each says what sets its skill apart: the task, the input, or " +
    "the moment it applies. Don't merge the skills.",
  "skill-listing":
    "The descriptions of all skills don't fit the harness's listing. Shorten the longest descriptions first, each " +
    "to what the skill does and when to use it.",
  "import-missing": LINK,
  "broken-link": LINK,
  "dead-rule":
    "The rule's globs match no file. Read the rule, find the files it is about, and write globs that match them " +
    "from the rule's own folder. When nothing in the repository fits, leave it.",
  "absolute-path":
    "Write the path relative to the file or the project. In an MCP config, take the part that differs per machine " +
    "from an environment variable, in the syntax the harness reads.",
  unread:
    "No harness reads this file. Link it from the file that should send the agent to it, with a line that says " +
    "when to read it.",
  "duplicate-skill":
    "Two skills of this name differ. When they do the same job, merge both texts into one that keeps every " +
    "requirement of both, and write it to both copies. When they do different things, leave it.",
  "duplicate-text":
    "Keep the text in one file and let the other import it, where its harness reads imports: Claude Code reads " +
    "@path in CLAUDE.md, Gemini CLI reads @path in GEMINI.md. Codex, OpenCode, and Cursor CLI read no imports in " +
    "AGENTS.md: leave such a pair.",
  frontmatter: SYNTAX,
  "bad-json": SYNTAX,
  "bad-toml": SYNTAX,
};

// The checks a model may fix: every one with a hint.
export const AI_RULES = Object.keys(HINTS) as LintRule[];
