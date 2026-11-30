import { BOM, type Case, checkCases, p, RULE, SKILL, utf16, ZWSP } from "./fix.fixture.ts";

// Fixes that change a file's text: its bytes, its hidden characters, its frontmatter.
const CASES: Case[] = [
  [
    "a byte order mark comes off",
    { [SKILL]: `${BOM}---\nname: x\n---\n` },
    p("lint.byteOrderMark", SKILL),
    { [SKILL]: "---\nname: x\n---\n" },
  ],
  [
    "UTF-16 LE with a mark",
    { "GEMINI.md": utf16("# Hi\r\nThere\r\n", true, true) },
    p("lint.utf16", "GEMINI.md"),
    { "GEMINI.md": "# Hi\r\nThere\r\n" },
  ],
  [
    "UTF-16 BE with a mark",
    { "CLAUDE.md": utf16("Привет\n", false, true) },
    p("lint.utf16", "CLAUDE.md"),
    { "CLAUDE.md": "Привет\n" },
  ],
  [
    "UTF-16 LE without a mark",
    { "AGENTS.md": utf16("Use Kotlin.\n", true, false) },
    p("lint.utf16", "AGENTS.md"),
    { "AGENTS.md": "Use Kotlin.\n" },
  ],
  [
    "UTF-16 BE without a mark",
    { "AGENTS.md": utf16("Use Kotlin.\n", false, false) },
    p("lint.utf16", "AGENTS.md"),
    { "AGENTS.md": "Use Kotlin.\n" },
  ],
  [
    "a code page stays as it is",
    { "AGENTS.md": new Uint8Array([0x63, 0x61, 0x66, 0xe9]) },
    p("lint.notUtf8", "AGENTS.md"),
    "fix.unknownEncoding",
  ],
  [
    "hidden characters leave, CRLF stays",
    { "CLAUDE.md": `a${ZWSP}b\r\nc${ZWSP}\r\n` },
    p("lint.hiddenText", "CLAUDE.md", {}, 1),
    { "CLAUDE.md": `ab\r\nc${ZWSP}\r\n` },
  ],
  [
    "an emoji keeps its joiner",
    { "CLAUDE.md": "👩\u{200D}💻 x\u{200D}y\n" },
    p("lint.hiddenText", "CLAUDE.md", {}, 1),
    { "CLAUDE.md": "👩\u{200D}💻 xy\n" },
  ],
  [
    "bidi controls leave",
    { "AGENTS.md": "x\u{202E}y\n" },
    p("lint.hiddenBidi", "AGENTS.md", {}, 1),
    { "AGENTS.md": "xy\n" },
  ],
  [
    "a field takes its name",
    { [SKILL]: "---\r\ndesciption: x\r\n---\r\n" },
    p("lint.unknownField", SKILL, { field: "desciption", suggestion: "description" }, 2),
    { [SKILL]: "---\r\ndescription: x\r\n---\r\n" },
  ],
  [
    "a field whose name is taken",
    { [SKILL]: "---\ndescription: x\nDescription: y\n---\n" },
    p("lint.unknownField", SKILL, { field: "Description", suggestion: "description" }, 3),
    "fix.fieldTaken",
  ],
  [
    "a TOML command's field",
    { ".gemini/commands/a.toml": 'Prompt = "x"\n' },
    p("lint.unknownField", ".gemini/commands/a.toml", { field: "Prompt", suggestion: "prompt" }, 1),
    { ".gemini/commands/a.toml": 'prompt = "x"\n' },
  ],
  [
    "path becomes paths",
    { ".claude/rules/a.md": "---\npath: src/**\n---\nx\n" },
    p("lint.ruleField", ".claude/rules/a.md", { field: "path" }),
    { ".claude/rules/a.md": "---\npaths: src/**\n---\nx\n" },
  ],
  [
    "a rule field with no twin",
    { ".claude/rules/a.md": "---\ndescription: x\n---\n" },
    p("lint.ruleField", ".claude/rules/a.md", { field: "description" }),
    "fix.noSuggestion",
  ],
  [
    'alwaysApply: "true"',
    { [RULE]: '---\nalwaysApply: "true"\n---\nx\n' },
    p("lint.alwaysApplyText", RULE, { value: "true" }),
    { [RULE]: "---\nalwaysApply: true\n---\nx\n" },
  ],
  [
    "alwaysApply: yes",
    { [RULE]: "---\nalwaysApply: yes\n---\nx\n" },
    p("lint.alwaysApplyText", RULE, { value: "yes" }),
    { [RULE]: "---\nalwaysApply: true\n---\nx\n" },
  ],
  [
    "alwaysApply: sometimes",
    { [RULE]: "---\nalwaysApply: sometimes\n---\n" },
    p("lint.alwaysApplyText", RULE, { value: "sometimes" }),
    "fix.noSuggestion",
  ],
  [
    "loose frontmatter gets quotes",
    { [SKILL]: "---\r\nname: x\r\ndescription: Use when: it's [late]\r\n---\r\n" },
    p("lint.looseFrontmatter", SKILL),
    { [SKILL]: '---\r\nname: x\r\ndescription: "Use when: it\'s [late]"\r\n---\r\n' },
  ],
  [
    ".cursorrules moves into a rule",
    { ".cursorrules": "No semicolons.\r\n" },
    p("lint.legacyCursorrules", ".cursorrules"),
    {
      ".cursorrules": undefined,
      ".cursor/rules/cursorrules.mdc": "---\r\nalwaysApply: true\r\n---\r\nNo semicolons.\r\n",
    },
  ],
];

checkCases(CASES);
