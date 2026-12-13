import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  CAPTURE_ADAPTERS,
  CURSOR_HOOKS,
  type Inventory,
  type OwnScope,
  ownScope,
  PROFILES,
  type Project,
  STATIC_ADAPTERS,
} from "#entities/harness/index.ts";
import { startProxy } from "#entities/proxy/index.ts";
import { type Config, egressOf, type NetworkSettings, resolveNetwork } from "#entities/user-config/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import { createTranslator } from "#shared/i18n/index.ts";
import type { Env } from "#shared/infra/index.ts";
import { createRedactor } from "#shared/redact/index.ts";
import { type Backend, mockBackend, realBackend } from "./backend.ts";
import { locateFixer } from "./binary.ts";
import { readCassette } from "./cassette.ts";
import { AiFailure } from "./failure.ts";
import { runRound } from "./round.ts";

export const REPORT_FILE = ".ctxray/fix-report.md";

const PROXY_VARIABLES = ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"];
const both = (name: string, value: string) => ({ [name]: value, [name.toLowerCase()]: value });

// MCP servers reach the network the way the user's own tools do: through the user's proxy, not the guard.
const shimEnvOf = (network: NetworkSettings, patterns: readonly RegExp[]) => {
  const env: Record<string, string> = {
    ...(network.httpsProxy && both("HTTPS_PROXY", network.httpsProxy)),
    ...(network.httpProxy && both("HTTP_PROXY", network.httpProxy)),
    ...(network.noProxy.length > 0 && both("NO_PROXY", network.noProxy.join(","))),
  };
  const unset = PROXY_VARIABLES.flatMap((name) => [name, name.toLowerCase()]).filter((name) => !(name in env));
  return { env, unset, patterns: patterns.map(({ source, flags }) => ({ source, flags })) };
};

export type AiOptions = { cassette?: string | undefined };

// The team's prompt: the file, then the text. In `replace` mode it's the whole prompt, so it must say where the
// findings go.
const teamPrompt = async (config: Config) => {
  const { file, text, mode } = config.autofix.prompt;
  const own = [file ? await Bun.file(file).text() : "", text ?? ""].filter((part) => part.trim() !== "").join("\n\n");
  if (mode === "replace" && !own.includes("{{findings}}")) AiFailure.throw("fix.ai.noFindingsSlot");
  return own;
};

// Everything a run with a model needs that doesn't change between rounds.
export const prepareAi = async (
  config: Config,
  env: Env,
  cwd: string,
  self: readonly string[],
  options: AiOptions,
  harnesses: readonly HarnessId[],
) => {
  const settings = config.autofix;
  const harness = settings.harness;
  const adapter = CAPTURE_ADAPTERS[harness] ?? AiFailure.throw("fix.ai.noAdapter", { harness });
  // Cursor CLI launches through an undocumented build: the config turns it on, as for its capture.
  const experimental = PROFILES[harness].experimentalModes.includes("capture");
  if (experimental && config.harnesses[harness]?.experimental !== true)
    AiFailure.throw("fix.ai.experimental", { harness });
  const model = settings.model ?? config.harnesses[harness]?.model ?? adapter.defaultModel;
  const network = resolveNetwork(
    { ...config, network: { ...config.network, ca: [...(config.network.ca ?? []), ...settings.ca] } },
    env,
  );
  const egress = await egressOf(network);
  let backend: Backend;
  if (options.cassette !== undefined)
    backend = mockBackend(await readCassette(resolve(cwd, options.cassette), options.cassette), settings.budget);
  else if (config.offline) return AiFailure.throw("fix.ai.offline");
  else backend = realBackend(settings, env, egress, { ...config.prices });
  const redactor = createRedactor(config.redact.patterns);
  return {
    settings,
    harness,
    adapter,
    model,
    backend,
    team: await teamPrompt(config),
    english: createTranslator("en"),
    titles: harnesses.map((id) => PROFILES[id].title),
    redact: (text: string) => redactor.text(text),
    locate: () => locateFixer(config, env, cwd, harness),
    egress,
    network,
    self,
    env,
    config,
  };
};
export type PreparedAi = Awaited<ReturnType<typeof prepareAi>>;

// Opens what the rounds share: the harness binary, the proxy, the run's own HOME. `close` takes it all down.
export const openRounds = async (ai: PreparedAi, project: Project) => {
  const hooks = ai.harness === "cursor-cli" && !ai.settings.projectConfig && project.files.includes(CURSOR_HOOKS);
  if (hooks) AiFailure.throw("fix.ai.cursorHooks", { file: CURSOR_HOOKS });
  if (ai.backend.kind === "real") ai.backend.check();
  const binary = await ai.locate();
  const own: OwnScope = { skills: ai.settings.skills, mcp: ai.settings.mcp };
  const user = await ownScope(ai.harness, own, project.root);
  const inventory = (await STATIC_ADAPTERS[ai.harness]?.discover(project)) as Inventory;
  const proxy = startProxy();
  const shimEnv = shimEnvOf(ai.network, ai.config.redact.patterns);
  const setup = {
    adapter: ai.adapter,
    binary,
    model: ai.model,
    provider: ai.settings.provider ?? ai.config.harnesses[ai.harness]?.provider,
    inventory,
    backend: ai.backend,
    user,
    ownConfigOnly: !ai.settings.projectConfig,
    mcp: { self: ai.self, shimEnv },
    remoteMcp: (target: string, onMessage: Parameters<typeof proxy.openMcp>[2]) =>
      proxy.openMcp(target, ai.egress, onMessage),
    path: ai.env["PATH"] ?? "/usr/bin:/bin",
    shell: { env: ai.env, project: project.root },
    timeout: ai.backend.kind === "mock" ? 120_000 : 900_000,
    reportFile: REPORT_FILE,
  };
  return {
    run: (copy: Parameters<typeof runRound>[2], prompt: Parameters<typeof runRound>[3], round: number) =>
      runRound(setup, proxy, copy, prompt, round),
    close: async () => {
      await proxy.stop();
      await rm(user.home, { recursive: true, force: true });
    },
    reportPath: (work: string) => join(work, REPORT_FILE),
  };
};
