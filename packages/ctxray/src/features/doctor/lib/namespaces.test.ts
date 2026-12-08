import { expect, test } from "bun:test";
import { namespaceChecks } from "./namespaces.ts";

// Codex runs each command in bubblewrap, which needs a user namespace. Docker's default seccomp profile
// forbids one, so the check tries one itself.
test.each([
  ["linux", true, [{ status: "ok", key: "doctor.userNamespaces" }]],
  ["linux", false, [{ status: "warning", key: "doctor.noUserNamespaces" }]],
  ["linux", undefined, []],
  ["darwin", false, []],
] as const)("%s, a namespace answers %p", async (os, answer, expected) => {
  const checks = await namespaceChecks(os, async () => answer);
  expect(checks.map(({ status, key }) => ({ status, key }))).toEqual([...expected]);
});
