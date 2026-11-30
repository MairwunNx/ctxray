// The file `ctxray types` writes: every rule path, skill name, and MCP server of the project and its test
// fixtures, as unions the selectors take.
export type ProjectNames = { rules: readonly string[]; skills: readonly string[]; mcp: readonly string[] };

export const TYPES_FILE = "ctxray-env.d.ts";

// One name a line, so adding a rule reads as one added line in review.
const union = (names: readonly string[]) =>
  names.length === 0
    ? " never"
    : [...new Set(names)]
        .toSorted()
        .map((name) => `\n      | ${JSON.stringify(name)}`)
        .join("");

export const renderTypes = ({
  rules,
  skills,
  mcp,
}: ProjectNames) => `// Written by \`ctxray types\`: the rules, skills, and MCP servers of this project and its test fixtures, so
// rule(), skill(), and mcp() in a test catch a typo before a run. Run it again after you add or rename one.
export {};

declare global {
  interface CtxrayProject {
    rules:${union(rules)};
    skills:${union(skills)};
    mcp:${union(mcp)};
  }
}
`;
