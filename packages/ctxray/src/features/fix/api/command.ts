import type { Problem } from "#entities/harness/index.ts";
import { CONFIG_OPTION, type Config } from "#entities/user-config/index.ts";
import type { CommandSpec, Handler } from "#shared/cli/index.ts";
import { ExitCode, HarnessId } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import { createRedactor } from "#shared/redact/index.ts";
import { type Renderer, span } from "#shared/render/index.ts";
import type { FixAction, FixReport } from "../fix.action.ts";
import { AiFailure } from "../lib/ai/failure.ts";
import { toJson } from "./json.ts";
import { fixView } from "./view.ts";

export const fixSpec: CommandSpec = {
  name: "fix",
  summary: "command.fix",
  options: {
    harness: { type: "string", summary: "option.harness", value: "ids" },
    "dry-run": { type: "boolean", summary: "option.fixDryRun" },
    json: { type: "boolean", summary: "option.json" },
    base: { type: "string", summary: "option.fixBase", value: "rev" },
    ai: { type: "boolean", summary: "option.fixAi" },
    "ai-cassette": { type: "string", summary: "option.fixAiCassette", value: "file" },
    config: CONFIG_OPTION,
  },
  usesConfig: true,
};

// What the config can set right, as opposed to the harness or the network letting the run down.
const CONFIG_FAILURES: readonly string[] = [
  "fix.ai.noKey",
  "fix.ai.noVariable",
  "fix.ai.noFindingsSlot",
  "fix.ai.cursorHooks",
  "fix.ai.experimental",
];

// Like `biome check --write`: the run fails while an error is left that no fix took.
export const createFixCommand =
  (fix: FixAction, t: Translate, renderer: Renderer, config: Config): Handler =>
  async (values) => {
    const harnesses =
      typeof values["harness"] === "string"
        ? values["harness"]
            .split(",")
            .map((id) => id.trim())
            .filter((id) => id !== "")
        : undefined;
    const unknown = harnesses?.find((id) => !HarnessId.safeParse(id).success);
    if (unknown !== undefined) {
      const known = HarnessId.options.join(", ");
      renderer.print([[span(t("error.unknownHarness", { name: unknown, known }), "failure")]]);
      return ExitCode.usage;
    }
    const dryRun = values["dry-run"] === true;
    const base = typeof values["base"] === "string" ? values["base"] : undefined;
    const cassette = typeof values["ai-cassette"] === "string" ? values["ai-cassette"] : undefined;
    const ai = values["ai"] === true || cassette !== undefined ? { cassette } : undefined;
    let result: FixReport;
    try {
      result = await fix({ harnesses: harnesses as HarnessId[] | undefined, dryRun, base, ai });
    } catch (error) {
      if (!(error instanceof AiFailure)) throw error;
      renderer.print([[span(t(error.key, error.params), "failure")]]);
      return CONFIG_FAILURES.includes(error.key) ? ExitCode.config : ExitCode.environment;
    }
    // Messages and the patch quote the files, so they pass the same redaction as any other output.
    const redactor = createRedactor(config.redact.patterns);
    const message = (problem: Problem) => redactor.text(t(problem.key, problem.params));
    const redact = (text: string) => redactor.text(text);
    if (values["json"] === true) renderer.print(toJson(result, dryRun, t, message, redact).map((line) => [span(line)]));
    else renderer.print(fixView(result, dryRun, t, message, redact));
    const errorLeft = result.outcomes.some(
      (outcome) => outcome.status !== "fixed" && outcome.problem.severity === "error",
    );
    return errorLeft ? ExitCode.failed : ExitCode.ok;
  };
createFixCommand.inject = ["fixAction", "t", "renderer", "config"] as const;
