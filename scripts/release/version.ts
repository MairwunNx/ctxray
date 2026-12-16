// Sets the version of a release in the files that carry it: `bun scripts/release/version.ts 1.0.0`. The CLI and
// its plugin ship together, and Claude Code and Codex update a plugin from the marketplace only when the version
// in its manifest changes. The value changes in place, so each file keeps the shape Biome gives it.
export const VERSIONED = [
  "packages/ctxray/package.json",
  "packages/claude-plugin/.claude-plugin/plugin.json",
  "packages/claude-plugin/.codex-plugin/plugin.json",
];

const FIELD = /^(\s*"version":\s*)"[^"]*"/m;

export const withVersion = (text: string, version: string): string => {
  if (!FIELD.test(text)) throw new Error('No "version" field to set');
  return text.replace(FIELD, (_, key: string) => `${key}${JSON.stringify(version)}`);
};

if (import.meta.main) {
  const version = process.argv[2];
  if (!version) throw new Error("usage: bun scripts/release/version.ts <version>");
  for (const path of VERSIONED) await Bun.write(path, withVersion(await Bun.file(path).text(), version));
}
