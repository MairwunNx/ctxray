// Builds ctxray's plugin for OpenCode, the npm package @mairwunnx/ctxray-opencode, into a folder that the release
// packs and publishes with the CLI. Its code is packaging/opencode/plugin.ts, its skills come from the Claude Code plugin.
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { stamp } from "./assets.ts";

const ROOT = join(import.meta.dir, "../..");
const SOURCE = join(ROOT, "packaging/opencode");
export const OPENCODE_PACKAGE = "@mairwunnx/ctxray-opencode";

// The ctxray skill reads a Claude Code session, and ctxray-test is a command here.
export const OPENCODE_SKILLS = ["write-tests"];

export const opencodePlugin = async (out: string, version: string) => {
  const cli: Record<string, unknown> = await Bun.file(join(ROOT, "packages/ctxray/package.json")).json();
  const result = await Bun.build({ entrypoints: [join(SOURCE, "plugin.ts")], target: "node", format: "esm" });
  const [code] = result.outputs;
  if (!result.success || !code) throw new AggregateError(result.logs, "can't bundle the OpenCode plugin");
  await Bun.write(join(out, "index.js"), await code.text());
  await stamp(join(SOURCE, "README.md"), join(out, "README.md"), version);
  await cp(join(ROOT, "LICENSE"), join(out, "LICENSE"));
  for (const skill of OPENCODE_SKILLS) {
    await cp(join(ROOT, "packages/claude-plugin/skills", skill), join(out, "skills", skill), { recursive: true });
  }
  const manifest = {
    name: OPENCODE_PACKAGE,
    version,
    description: "ctxray in OpenCode: the ctxray MCP server, /ctxray-test, and the write-tests skill",
    keywords: ["opencode", "opencode-plugin", "ctxray"],
    license: cli["license"],
    repository: { ...(cli["repository"] as object), directory: "packaging/opencode" },
    homepage: cli["homepage"],
    bugs: cli["bugs"],
    type: "module",
    // OpenCode 2.x loads the "." export as the server plugin, OpenCode 1.x imports the package.
    exports: { ".": "./index.js", "./package.json": "./package.json" },
    main: "./index.js",
  };
  await Bun.write(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
};
