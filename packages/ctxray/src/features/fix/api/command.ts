import type { Problem } from "#entities/harness/index.ts";
import { CONFIG_OPTION, type Config } from "#entities/user-config/index.ts";
import type { CommandSpec, Handler } from "#shared/cli/index.ts";
import { ExitCode, HarnessId } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import { createRedactor } from "#shared/redact/index.ts";
import { type Renderer, span } from "#shared/render/index.ts";
import type { FixAction } from "../fix.action.ts";
import { fixView } from "./view.ts";

export const fixSpec: CommandSpec = {
  name: "fix",
  summary: "command.fix",
  options: {
    harness: { type: "string", summary: "option.harness", value: "ids" },
    "dry-run": { type: "boolean", summary: "option.fixDryRun" },
    config: CONFIG_OPTION,
  },
  usesConfig: true,
};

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
    const result = await fix({ harnesses: harnesses as HarnessId[] | undefined, dryRun });
    // Messages and the patch quote the files, so they pass the same redaction as any other output.
    const redactor = createRedactor(config.redact.patterns);
    const message = (problem: Problem) => redactor.text(t(problem.key, problem.params));
    renderer.print(fixView(result, dryRun, t, message, (text) => redactor.text(text)));
    const errorLeft = result.outcomes.some(
      (outcome) => outcome.status !== "fixed" && outcome.problem.severity === "error",
    );
    return errorLeft ? ExitCode.failed : ExitCode.ok;
  };
createFixCommand.inject = ["fixAction", "t", "renderer", "config"] as const;
