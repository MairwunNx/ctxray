import type { Activation } from "#shared/contract/index.ts";

// What reached the model, the way every layer's checks see it: a loadout of L3 to L5, what one L5 step added,
// or one run of L6 and L7.
export type Contents = {
  rules: readonly { path: string; activation: Activation | undefined }[];
  loaded: readonly { name: string; path: string | undefined }[]; // skills whose body is in context
  listed: readonly { name: string; path: string | undefined }[]; // skills the model sees by description
  servers: readonly string[]; // MCP servers connected, or in a run the ones the agent called
  tools: readonly string[]; // MCP tools as `server/tool`
  diff: boolean; // what a step added: every entry counts as loaded on demand
};

type Source = {
  rules: readonly { path: string; activation?: Activation | undefined }[];
  skills: {
    listed: readonly { name: string; path?: string | undefined }[];
    loaded: readonly { name: string; path?: string | undefined }[];
  };
  mcp: {
    servers: readonly { name: string }[];
    tools?: readonly { server: string; name: string; shadowedBy?: unknown }[];
  };
};

export const contentsOfLoadout = (loadout: Source): Contents => ({
  rules: loadout.rules.map(({ path, activation }) => ({ path, activation })),
  loaded: loadout.skills.loaded.map(({ name, path }) => ({ name, path })),
  listed: loadout.skills.listed.map(({ name, path }) => ({ name, path })),
  servers: loadout.mcp.servers.map(({ name }) => name),
  tools: (loadout.mcp.tools ?? []).filter((tool) => !tool.shadowedBy).map(({ server, name }) => `${server}/${name}`),
  diff: false,
});

const attached = new WeakMap<object, Contents>();

export const attachContents = <T extends object>(view: T, contents: Contents): T => {
  attached.set(view, contents);
  return view;
};

export const contentsOf = (value: unknown) =>
  typeof value === "object" && value !== null ? attached.get(value) : undefined;

// A loadout of every file a glob matched, each on its own: a check holds when it holds for each file.
export type EachFile = { file: string; contents: Contents };
const perFile = new WeakMap<object, { files: readonly EachFile[]; matched: number }>();

// `matched`: how many files the glob matched, of which `files` are the sample.
export const attachEach = <T extends object>(view: T, files: readonly EachFile[], matched: number): T => {
  perFile.set(view, { files, matched });
  return view;
};

export const eachOf = (value: unknown) =>
  typeof value === "object" && value !== null ? perFile.get(value) : undefined;
