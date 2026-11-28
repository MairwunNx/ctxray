import { type Problem, ruleOf, ruleUrl } from "#entities/harness/index.ts";
import { INSPECTION_SCHEMA_VERSION, type InspectedProblem, type Inspection } from "#shared/contract/index.ts";
import type { Translate } from "#shared/i18n/index.ts";
import type { InspectResult } from "../inspect.action.ts";

const toProblem = (problem: Problem, message: (problem: Problem) => string, t: Translate): InspectedProblem => {
  const rule = ruleOf(problem.key);
  return {
    severity: problem.severity,
    key: problem.key,
    ...(rule && { rule, url: ruleUrl(rule, t) }),
    message: message(problem),
    path: problem.path,
    ...(problem.line === undefined ? {} : { line: problem.line }),
  };
};

// `--json` prints the Inspection contract, one line of text per printed line.
export const toJson = (result: InspectResult, message: (problem: Problem) => string, t: Translate): string[] => {
  const inspection: Inspection = {
    schemaVersion: INSPECTION_SCHEMA_VERSION,
    harnesses: result.harnesses.map((harness) => ({
      ...harness,
      problems: harness.problems.map((problem) => toProblem(problem, message, t)),
    })),
    unsupported: result.unsupported,
  };
  return JSON.stringify(inspection, null, 2).split("\n");
};
