import { access, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { POLICY_CHECKS, type Policy, UserConfig } from "#shared/contract/index.ts";
import { allInOrder, type Env } from "#shared/infra/index.ts";
import { type Config, finalizeConfig } from "./config.ts";
import { mergeConfigs } from "./merge.ts";
import { ConfigFailure, type ConfigProblem, fail, issueProblem, zodErrors } from "./problem.ts";
import { CONFIG_FILES, readConfigFile } from "./read.ts";

export type LoadResult = { ok: true; config: Config } | { ok: false; problems: readonly ConfigProblem[] };
export type ConfigLoader = (path: string | undefined, lang: string) => Promise<LoadResult>;

type Layer = { file: string; config: UserConfig };

const checksNothing = (policy: Policy) => POLICY_CHECKS.every((check) => policy[check] === undefined);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const exists = async (file: string) =>
  (await Bun.file(file).exists()) || (await stat(file).catch(() => undefined)) !== undefined;

const firstMissing = async (paths: readonly string[] | undefined) => {
  const present = await Promise.all((paths ?? []).map(exists));
  return paths?.find((_, index) => !present[index]);
};
// .git is a folder in a clone and a file in a worktree or submodule.
const isRepoRoot = (dir: string) =>
  access(join(dir, ".git")).then(
    () => true,
    () => false,
  );

const configIn = async (dir: string): Promise<string | undefined> => {
  const present = await Promise.all(CONFIG_FILES.map((name) => exists(join(dir, name))));
  const found = CONFIG_FILES.filter((_, index) => present[index]);
  if (found.length > 1) fail("config.ambiguous", { files: found.join(", ") });
  return found[0] === undefined ? undefined : join(dir, found[0]);
};

// From a subfolder, like tests/, the project's config still applies: the search goes up to the repository root.
const findUp = async (dir: string): Promise<string | undefined> => {
  const file = await configIn(dir);
  if (file !== undefined) return file;
  const parent = dirname(dir);
  if (parent === dir || (await isRepoRoot(dir))) return undefined;
  return findUp(parent);
};

export const createConfigLoader = (cwd: string, env: Env): ConfigLoader => {
  const show = (file: string) => {
    const path = relative(cwd, file);
    return path.startsWith("..") || isAbsolute(path) ? file : path;
  };

  const find = async (path: string | undefined): Promise<string | undefined> => {
    if (path !== undefined) {
      const file = resolve(cwd, path);
      return (await exists(file)) ? file : fail("config.missing", { file: path });
    }
    return findUp(cwd);
  };

  // A path in a config is relative to that config, so an org package can ship its own CA file.
  const withOwnPaths = async (config: UserConfig, file: string): Promise<UserConfig> => {
    const own = (path: string) => resolve(dirname(file), path);
    const ca = config.network?.ca?.map(own);
    const missingCa = await firstMissing(ca);
    if (missingCa !== undefined) fail("config.caMissing", { where: show(file), file: missingCa });
    const { autofix } = config;
    const fixCa = autofix?.ca?.map(own);
    const skills = autofix?.skills?.map(own);
    const prompt = autofix?.prompt?.file === undefined ? undefined : own(autofix.prompt.file);
    const missing =
      (await firstMissing(fixCa)) ??
      (await firstMissing(skills)) ??
      (await firstMissing(prompt === undefined ? undefined : [prompt]));
    if (missing !== undefined) fail("config.fileMissing", { where: show(file), file: missing });
    return {
      ...config,
      ...(ca && { network: { ...config.network, ca } }),
      ...(autofix && {
        autofix: {
          ...autofix,
          ...(fixCa && { ca: fixCa }),
          ...(skills && { skills }),
          ...(prompt && { prompt: { ...autofix.prompt, file: prompt } }),
        },
      }),
    };
  };

  const extended = (specifier: string, file: string) => {
    try {
      return Bun.resolveSync(specifier, dirname(file));
    } catch {
      return fail("config.extendsMissing", { name: specifier, where: show(file) });
    }
  };

  // Depth first, so every config comes after the ones it extends and wins over them.
  const collect = async (file: string, chain: readonly string[], lang: string): Promise<Layer[]> => {
    if (chain.includes(file)) fail("config.cycle", { chain: [...chain, file].map(show).join(" → ") });
    let raw: unknown;
    try {
      raw = await readConfigFile(file);
    } catch (error) {
      fail("config.unreadable", { file: show(file), message: message(error) });
    }
    if (raw === undefined) fail("config.noDefault", { file: show(file) });
    const parsed = UserConfig.safeParse(raw, { error: zodErrors(lang) });
    if (!parsed.success) throw new ConfigFailure(parsed.error.issues.map((issue) => issueProblem(issue, show(file))));
    const config = await withOwnPaths(parsed.data, file);
    const specifiers = typeof config.extends === "string" ? [config.extends] : (config.extends ?? []);
    const targets = specifiers.map((specifier) => extended(specifier, file));
    const layers = await allInOrder(targets.map((target) => collect(target, [...chain, file], lang)));
    return [...layers.flat(), { file, config }];
  };

  return async (path, lang) => {
    try {
      const file = await find(path);
      const layers = file === undefined ? [] : await collect(file, [], lang);
      const merged = layers.reduce<UserConfig>((base, layer) => mergeConfigs(base, layer.config), {});
      const files = layers.map((layer) => show(layer.file));
      const empty = merged.policies?.find(checksNothing);
      if (empty) fail("config.emptyPolicy", { id: empty.id, files: files.join(", ") });
      return { ok: true, config: finalizeConfig(merged, env, files) };
    } catch (error) {
      if (error instanceof ConfigFailure) return { ok: false, problems: error.problems };
      throw error;
    }
  };
};
createConfigLoader.inject = ["cwd", "env"] as const;
