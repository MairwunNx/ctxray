import { CONFIG_OPTION } from "#entities/user-config/index.ts";
import type { CommandSpec, Handler } from "#shared/cli/index.ts";
import { ExitCode } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import { type Renderer, span } from "#shared/render/index.ts";
import type { TypesAction } from "../types.action.ts";

export const typesSpec: CommandSpec = {
  name: "types",
  summary: "command.types",
  options: {
    check: { type: "boolean", summary: "option.typesCheck" },
    output: { type: "string", summary: "option.output", value: "file" },
    config: CONFIG_OPTION,
  },
  usesConfig: true,
};

export const createTypesCommand =
  (types: TypesAction, t: Translate, renderer: Renderer): Handler =>
  async (values) => {
    const check = values["check"] === true;
    const out = typeof values["output"] === "string" ? values["output"] : undefined;
    const { file, names, state } = await types({ out, check });
    const counts = { file, rules: names.rules.length, skills: names.skills.length, servers: names.mcp.length };
    if (state === "stale") {
      renderer.print([[span(` ${t("types.stale", { file })}`, "failure")]]);
      return ExitCode.failed;
    }
    renderer.print([[span(` ${t(state === "fresh" ? "types.fresh" : "types.written", counts)}`, "success")]]);
    return ExitCode.ok;
  };
createTypesCommand.inject = ["typesAction", "t", "renderer"] as const;
