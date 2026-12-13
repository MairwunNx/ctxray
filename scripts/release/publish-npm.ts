// Publishes the tarballs scripts/release.ts packed into dist/release/npm/packs: publish.ts holds the order,
// the retries, and the skip of a version npm already has.
//   bun scripts/release/publish-npm.ts --tag latest|next [--dry-run]
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { $ } from "bun";
import { publishAll } from "./publish.ts";

const DIR = "dist/release/npm/packs";
const { values } = parseArgs({ options: { tag: { type: "string" }, "dry-run": { type: "boolean" } } });
const tag = values.tag;
if (tag !== "latest" && tag !== "next") throw new Error("--tag takes latest or next");
const dry = values["dry-run"] === true;

const manifestOf = async (tarball: string) =>
  JSON.parse(await $`tar -xzOf ${tarball} package/package.json`.text()) as { name: string; version: string };

const tarballs = (await readdir(DIR)).filter((name) => name.endsWith(".tgz")).map((name) => join(DIR, name));
const packages = await Promise.all(tarballs.map(async (path) => ({ path, ...(await manifestOf(path)) })));

// Provenance links each package to the workflow run that built it, it needs the run's OIDC token.
const provenance = process.env["GITHUB_ACTIONS"] === "true" && !dry ? ["--provenance"] : [];
await publishAll(packages, {
  published: async (name, version) =>
    (await $`npm view ${`${name}@${version}`} version`.nothrow().quiet().text()).trim() === version,
  publish: async (path) => {
    await $`npm publish ${path} --access public --tag ${tag} ${provenance} ${dry ? ["--dry-run"] : []}`;
  },
  wait: (ms) => Bun.sleep(ms),
  log: (line) => console.log(line),
});
