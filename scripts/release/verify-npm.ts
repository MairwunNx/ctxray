// Installs the npm packages scripts/release.ts packed the way a user would, into a clean project, with npm on
// Node: the launcher has to find this machine's platform package and run its binary, and a test file has to
// typecheck against the package's types under every module resolution, with the library check on.
//   node scripts/release/verify-npm.ts <packs dir>
// Only node: modules here, so Node runs it as it is, on a machine without Bun.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const packs = resolve(process.argv[2] ?? "dist/release/npm/packs");
const musl = process.platform === "linux" && readdirSync("/lib").some((name) => name.startsWith("ld-musl-"));
const os = process.platform === "win32" ? "windows" : process.platform;
const platform = `${os}-${process.arch}${musl ? "-musl" : ""}`;
const tarballs = readdirSync(packs).filter((name) => name.endsWith(".tgz"));
const tarball = (prefix: string) => {
  const found = tarballs.find((name) => name.startsWith(prefix) && /^\d/.test(name.slice(prefix.length)));
  if (!found) throw new Error(`No ${prefix}<version>.tgz in ${packs}`);
  return join(packs, found);
};
const main = tarball("mairwunnx-ctxray-");
const version = main.slice(main.lastIndexOf("mairwunnx-ctxray-") + "mairwunnx-ctxray-".length, -".tgz".length);

const dir = mkdtempSync(join(tmpdir(), "ctxray-npm-"));
const shell = process.platform === "win32";
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { cwd: dir, encoding: "utf8", shell, stdio: ["ignore", "pipe", "inherit"] });
writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "clean", private: true, type: "module" }));
// The platform package goes in by file: npm would look for this version of it in the registry otherwise.
run("npm", ["install", "--no-audit", "--no-fund", main, tarball(`mairwunnx-ctxray-${platform}-`), "typescript@5"]);

const shown = run(join(dir, "node_modules", ".bin", shell ? "ctxray.cmd" : "ctxray"), ["--version"]).trim();
if (shown !== `ctxray ${version}`) throw new Error(`ctxray --version printed “${shown}”, not ctxray ${version}`);
console.log(`${platform}: ${shown}`);

writeFileSync(
  join(dir, "audit.test.ts"),
  `import { defineConfig, expect, rule, skills, suite, test, type Rule, type Runs } from "@mairwunnx/ctxray";
export default defineConfig({});
export const used: unknown[] = [expect, rule, skills, suite, test];
export type Used = [Rule, Runs];
`,
);
for (const [module, resolution] of [
  ["nodenext", "nodenext"],
  ["preserve", "bundler"],
  ["commonjs", "node10"],
]) {
  const options = { strict: true, noEmit: true, module, moduleResolution: resolution, target: "es2022" };
  // No DOM, no @types/node, and the library check on: the types have to stand on their own.
  const strictest = { lib: ["es2022"], types: [], skipLibCheck: false };
  // zod's CommonJS declarations need esModuleInterop, as every project on node10 sets.
  const deprecated = resolution === "node10" ? { ignoreDeprecations: "5.0", esModuleInterop: true } : {};
  const config = { compilerOptions: { ...options, ...strictest, ...deprecated } };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ ...config, files: ["audit.test.ts"] }));
  run("node", [join(dir, "node_modules", "typescript", "bin", "tsc"), "-p", "."]);
  console.log(`${platform}: the types check with moduleResolution ${resolution}`);
}
