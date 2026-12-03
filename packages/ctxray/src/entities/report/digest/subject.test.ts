import { expect, test } from "bun:test";
import { plainSubject } from "./subject.ts";

test.each([
  ['loads(anyOf(["capsa", "capsa-setup"]))', "loads(anyOf(capsa, capsa-setup))"],
  ['not loads(["capsa", "capsa-new"])', "not loads(capsa, capsa-new)"],
  ["loads(skill(refunds))", "loads(skill(refunds))"],
])("%s reads %s", (subject, plain) => {
  expect(plainSubject(subject)).toBe(plain);
});
