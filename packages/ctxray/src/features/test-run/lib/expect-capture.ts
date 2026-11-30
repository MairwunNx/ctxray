import { PROFILES } from "#entities/harness/index.ts";
import { type CapturedRequest, isRequest } from "./captured.ts";
import { CheckFailure, fail, show } from "./failure.ts";

const requestOf = (actual: unknown, matcher: string): CapturedRequest =>
  isRequest(actual) ? actual : fail("expect.notRequest", { matcher, received: show(actual) });

// L5 matchers on one step of a session.
export const captureMatchers = (actual: unknown, negated: boolean) => ({
  // What the harness loaded matches what ctxray's L3 resolver predicts for the same cwd and files read.
  toAgreeWithResolver: () => {
    if (negated) fail("expect.noNot", { matcher: "toAgreeWithResolver()" });
    const step = requestOf(actual, "toAgreeWithResolver()");
    const { predicted } = step;
    const loaded = new Set(step.rules.map((rule) => rule.path));
    const expected = new Set(predicted.rules.map((rule) => rule.path));
    const projectSkills = new Set(step.skills.listed.filter((skill) => !skill.builtin).map((skill) => skill.name));
    const predictedSkills = new Set(predicted.skills.listed.map((skill) => skill.name));
    const onlyHarness = [...loaded.difference(expected), ...projectSkills.difference(predictedSkills)];
    const onlyResolver = [...expected.difference(loaded), ...predictedSkills.difference(projectSkills)];
    if (onlyHarness.length === 0 && onlyResolver.length === 0) return;
    const harness = PROFILES[step.harness].title;
    throw new CheckFailure("drift.found", { harness, version: step.version }, [
      ...(onlyHarness.length > 0 ? [{ label: "drift.onlyHarness" as const, value: onlyHarness.join(", ") }] : []),
      ...(onlyResolver.length > 0 ? [{ label: "drift.onlyResolver" as const, value: onlyResolver.join(", ") }] : []),
    ]);
  },
});
