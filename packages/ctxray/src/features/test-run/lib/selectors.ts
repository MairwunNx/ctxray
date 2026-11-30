import type { ItemSet } from "./rules.ts";

const SUBJECT = Symbol("ctxray.subject");

declare global {
  // The rules, skills, and MCP servers of your project. `ctxray types` writes a file that fills it in, and from
  // then on rule(), skill(), and mcp() take only what the project holds: a typo doesn't compile.
  interface CtxrayProject {}
}

type Known<K extends string> = CtxrayProject extends { [P in K]: infer T extends string } ? T : string;
export type RulePath = Known<"rules">;
export type SkillName = Known<"skills">;
export type McpServerName = Known<"mcp">;

// What a check asks about. `rule()`, `skill()`, and `mcp()` name one thing, `only()`, `anyOf()`, and
// `nothing()` say how it relates to the rest of what loaded.
export type RuleSubject = { readonly [SUBJECT]: "rule"; readonly path: string };
export type SkillSubject = { readonly [SUBJECT]: "skill"; readonly name: string };
export type McpToolSubject = { readonly [SUBJECT]: "mcpTool"; readonly server: string; readonly name: string };
export type McpSubject = {
  readonly [SUBJECT]: "mcp";
  readonly server: string;
  tool: (name: string) => McpToolSubject;
};
export type OnlySubject = { readonly [SUBJECT]: "only"; readonly of: Target };
export type AnyOfSubject = { readonly [SUBJECT]: "anyOf"; readonly of: Target };
export type NothingSubject = { readonly [SUBJECT]: "nothing" };
export type Subject =
  | RuleSubject
  | SkillSubject
  | McpSubject
  | McpToolSubject
  | OnlySubject
  | AnyOfSubject
  | NothingSubject;

// What `loads()`, `lists()`, and `tokens()` take: a string (a path, a name, or a glob), a selector, a set, or a
// list of them, every one of which counts.
export type Target = Subject | ItemSet | string | readonly Target[];

export const isSubject = (value: unknown): value is Subject =>
  typeof value === "object" && value !== null && SUBJECT in value;

export const subjectKind = (subject: Subject) => subject[SUBJECT];

export const rule = (path: RulePath): RuleSubject => ({ [SUBJECT]: "rule", path });
export const skill = (name: SkillName): SkillSubject => ({ [SUBJECT]: "skill", name });
export const mcp = (server: McpServerName): McpSubject => ({
  [SUBJECT]: "mcp",
  server,
  tool: (name) => ({ [SUBJECT]: "mcpTool", server, name }),
});
// This and nothing else that loads on demand: rules by path or intent, skills.
export const only = (of: Target): OnlySubject => ({ [SUBJECT]: "only", of });
// At least one of them.
export const anyOf = (of: Target): AnyOfSubject => ({ [SUBJECT]: "anyOf", of });
// Nothing that loads on demand.
export const nothing = (): NothingSubject => ({ [SUBJECT]: "nothing" });
