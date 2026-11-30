import { createInjector } from "typed-inject";
import { type Config, createConfigLoader } from "#entities/user-config/index.ts";
import { createCacheAction } from "#features/cache/index.ts";
import { createCalibrateAction } from "#features/calibrate/index.ts";
import { createDiffAction, createDiffFileAction, createDiffReportAction } from "#features/diff/index.ts";
import { createDoctorAction } from "#features/doctor/index.ts";
import { createFixAction } from "#features/fix/index.ts";
import { createGenPromptsAction } from "#features/gen-prompts/index.ts";
import {
  createHarnessAddAction,
  createHarnessInstallAction,
  createHarnessListAction,
  createHarnessPackAction,
  createHarnessRemoveAction,
  createHarnessUpgradeAction,
} from "#features/harness-install/index.ts";
import { createInitAction } from "#features/init/index.ts";
import { createInspectAction } from "#features/inspect/index.ts";
import { createMcpAddAction, createMcpCallAction } from "#features/mcp-serve/index.ts";
import { createSessionAction } from "#features/session/index.ts";
import { createShowConfigAction } from "#features/show-config/index.ts";
import { createShowReportAction } from "#features/show-report/index.ts";
import {
  createBaselineAction,
  createStartingLoadout,
  createTestRunAction,
  createTypesAction,
} from "#features/test-run/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { Env } from "#shared/infra/index.ts";
import type { Renderer } from "#shared/render/index.ts";
import { VERSION } from "./package-info.ts";
import { SELF } from "./self.ts";
import type { Settings } from "./settings.ts";

export const createContainer = (env: Env, cwd: string) =>
  createInjector()
    .provideValue("env", env)
    .provideValue("cwd", cwd)
    .provideValue("version", VERSION)
    .provideValue("self", SELF)
    .provideFactory("configLoader", createConfigLoader)
    .provideFactory("initAction", createInitAction);
export type Container = ReturnType<typeof createContainer>;

// One child injector per run: what the flags and the config decided lives in it and goes away with it.
export const createRunInjector = (
  container: Container,
  settings: Settings,
  t: Translate,
  renderer: Renderer,
  config: Config,
) =>
  container
    // `--ci` runs as in CI everywhere: the lockfile frozen too, not only the plain output.
    .provideValue("env", settings.ci ? { ...container.resolve("env"), CI: "true" } : container.resolve("env"))
    .provideValue("settings", settings)
    .provideValue("t", t)
    .provideValue("renderer", renderer)
    .provideValue("config", config)
    .provideFactory("showConfigAction", createShowConfigAction)
    .provideFactory("inspectAction", createInspectAction)
    .provideFactory("fixAction", createFixAction)
    .provideFactory("testRunAction", createTestRunAction)
    .provideFactory("harnessAddAction", createHarnessAddAction)
    .provideFactory("harnessRemoveAction", createHarnessRemoveAction)
    .provideFactory("harnessInstallAction", createHarnessInstallAction)
    .provideFactory("harnessListAction", createHarnessListAction)
    .provideFactory("harnessPackAction", createHarnessPackAction)
    .provideFactory("startingLoadout", createStartingLoadout)
    .provideFactory("harnessUpgradeAction", createHarnessUpgradeAction)
    .provideFactory("cacheAction", createCacheAction)
    .provideFactory("sessionAction", createSessionAction)
    .provideFactory("mcpCallAction", createMcpCallAction)
    .provideFactory("mcpAddAction", createMcpAddAction)
    .provideFactory("doctorAction", createDoctorAction)
    .provideFactory("calibrateAction", createCalibrateAction)
    .provideFactory("genPromptsAction", createGenPromptsAction)
    .provideFactory("showReportAction", createShowReportAction)
    .provideFactory("diffAction", createDiffAction)
    .provideFactory("diffFileAction", createDiffFileAction)
    .provideFactory("diffReportAction", createDiffReportAction)
    .provideFactory("baselineAction", createBaselineAction)
    .provideFactory("typesAction", createTypesAction);
export type RunInjector = ReturnType<typeof createRunInjector>;
