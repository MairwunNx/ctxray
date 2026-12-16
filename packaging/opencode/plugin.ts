// ctxray's plugin for OpenCode, published as @mairwunnx/ctxray-opencode. It brings the ctxray MCP server, the
// /ctxray-test command, and the skills next to this file. OpenCode 1.x calls server() and reads the hooks it returns,
// OpenCode 2.x calls setup() with its domains. Each version ignores the other's entry, so one package serves both.
// A server, command, or skill of the user's with the same name stays as it is.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const NAME = "ctxray";
export const COMMAND = "ctxray-test";
export const MCP = { type: "local", command: ["ctxray", "mcp", "--harness", "opencode"] } as const;
export const DESCRIPTION = "Run the project's ctxray tests and explain what failed";
// The prompt of skills/ctxray-test/SKILL.md in the Claude Code plugin. OpenCode 1.x calls its tool bash, 2.x shell.
export const TEMPLATE = `Run \`ctxray test $ARGUMENTS\` from the project root with the shell tool.

When every test passes, say so in one line. Otherwise, for each failed test give its name, layer, and harness, what it expected and what it got, and the smallest change to the rules, skills, or test that would fix it. Don't change any file unless the user asks.`;

type Entries = Record<string, unknown>;
// The part of OpenCode 1.x's config the plugin touches.
export type ConfigV1 = { mcp?: Entries; command?: Entries; skills?: { paths?: string[]; urls?: string[] } };

type Skill = { id: string; name: string; description?: string; path: string; content: string };
type Command = {
  name: string;
  description: string;
  execute: (input: { sessionID: string; prompt: { text: string }; delivery: string }) => Promise<void>;
};
type Transform<Editor> = { transform: (edit: (editor: Editor) => void) => Promise<unknown> };
// The part of OpenCode 2.x's plugin context the plugin touches.
export type ContextV2 = {
  mcp: Transform<{ get: (name: string) => unknown; set: (name: string, config: typeof MCP) => void }>;
  skill: Transform<{ get: (id: string) => unknown; add: (skill: Skill) => void }>;
  command: Transform<{ add: (command: Command) => void }>;
  session: { prompt: (input: { sessionID: string; text: string; delivery: string }) => Promise<unknown> };
};

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

// Every skill folder under `skills`, as OpenCode 2.x takes it: the body without the frontmatter.
export const readSkills = async (skills: string): Promise<Skill[]> => {
  const names = (await readdir(skills, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  return Promise.all(
    names.map(async ({ name }) => {
      const path = join(skills, name, "SKILL.md");
      const text = await readFile(path, "utf8");
      const head = FRONTMATTER.exec(text);
      const description = head?.[1] && /^description:\s*(.+)$/m.exec(head[1])?.[1]?.trim();
      const content = head ? text.slice(head[0].length) : text;
      return { id: name, name, path, content, ...(description ? { description } : {}) };
    }),
  );
};

export const createPlugin = (root: string) => {
  const skills = join(root, "skills");
  return {
    id: NAME,
    server: async () => ({
      config: async (config: ConfigV1) => {
        config.mcp = { [NAME]: { ...MCP, command: [...MCP.command] }, ...config.mcp };
        config.command = { [COMMAND]: { description: DESCRIPTION, template: TEMPLATE }, ...config.command };
        config.skills = { ...config.skills, paths: [...(config.skills?.paths ?? []), skills] };
      },
    }),
    setup: async (context: ContextV2) => {
      const found = await readSkills(skills);
      await context.mcp.transform((editor) => {
        if (editor.get(NAME) === undefined) editor.set(NAME, MCP);
      });
      await context.skill.transform((editor) => {
        for (const skill of found) if (editor.get(skill.id) === undefined) editor.add(skill);
      });
      await context.command.transform((editor) =>
        editor.add({
          name: COMMAND,
          description: DESCRIPTION,
          execute: async ({ sessionID, prompt, delivery }) => {
            const args = prompt.text.trim();
            const text = TEMPLATE.replace(" $ARGUMENTS", args === "" ? "" : ` ${args}`);
            await context.session.prompt({ ...prompt, sessionID, delivery, text });
          },
        }),
      );
    },
  };
};

export default createPlugin(dirname(fileURLToPath(import.meta.url)));
