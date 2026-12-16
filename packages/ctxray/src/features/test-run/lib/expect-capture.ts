import { copiesKeyOf, PROFILES } from "#entities/harness/index.ts";
import { type CapturedRequest, isRequest } from "./captured.ts";
import { CheckFailure, fail, show } from "./failure.ts";

// What one list holds beyond the other, a copy twice in one counting as one more.
const beyond = (some: readonly string[], other: readonly string[]) => {
  const rest = [...other];
  return some.filter((item) => {
    const at = rest.indexOf(item);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
};

type Named = { name: string; path?: string | undefined; oneOf?: boolean | undefined };
const skillKey = ({ name, path }: Named) => `${name} (${path ?? ""})`;

type CopiesKey = (skill: Named) => string;

// Of the copies L3 marks `oneOf`, the harness lists any one: the one it took stands for them all. When it
// took none of them, all of them stay expected.
const chosen = (harness: readonly Named[], resolver: readonly Named[], keyOf: CopiesKey) =>
  resolver.filter((skill) => {
    if (!skill.oneOf) return true;
    const copies = resolver.filter((one) => one.oneOf && keyOf(one) === keyOf(skill)).map(skillKey);
    const took = harness.find((one) => copies.includes(skillKey(one)));
    return took === undefined || skillKey(took) === skillKey(skill);
  });

// Skills by name and path: a skill listed twice, or the copy of another folder, is a difference too.
export const skillDrift = (harness: readonly Named[], resolver: readonly Named[], keyOf: CopiesKey) => {
  const [listed, predicted] = [harness.map(skillKey), chosen(harness, resolver, keyOf).map(skillKey)];
  return { onlyHarness: beyond(listed, predicted), onlyResolver: beyond(predicted, listed) };
};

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
    const skills = skillDrift(
      step.skills.listed.filter((skill) => !skill.builtin),
      predicted.skills.listed,
      copiesKeyOf(predicted.harness),
    );
    const onlyHarness = [...loaded.difference(expected), ...skills.onlyHarness];
    const onlyResolver = [...expected.difference(loaded), ...skills.onlyResolver];
    if (onlyHarness.length === 0 && onlyResolver.length === 0) return;
    const harness = PROFILES[step.harness].title;
    throw new CheckFailure("drift.found", { harness, version: step.version }, [
      ...(onlyHarness.length > 0 ? [{ label: "drift.onlyHarness" as const, value: onlyHarness.join(", ") }] : []),
      ...(onlyResolver.length > 0 ? [{ label: "drift.onlyResolver" as const, value: onlyResolver.join(", ") }] : []),
    ]);
  },
});
