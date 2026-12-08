import { expect, test } from "bun:test";
import { sandboxed, sandboxProfile, sandboxRefusal } from "./sandbox.ts";

test("the profile lets the run write only into its own folder", () => {
  expect(sandboxProfile("/tmp/run")).toContain('(subpath "/tmp/run")');
  expect(sandboxProfile("/tmp/run")).toContain("(deny file-write*");
});

test("only macOS gets sandbox-exec", () => {
  expect(sandboxed(["claude", "-p"], "/tmp/run", "linux")).toEqual(["claude", "-p"]);
  if (process.platform === "darwin") expect(sandboxed(["claude"], "/r", "darwin")[0]).toEndWith("sandbox-exec");
});

test.skipIf(process.platform !== "darwin")("a write outside the run folder fails", async () => {
  const outside = `${process.env["HOME"]}/ctxray-sandbox-probe-${process.pid}`;
  const probe = Bun.spawn(sandboxed(["sh", "-c", `echo x > ${outside}`], "/private/tmp/ctxray-nothing"), {
    stderr: "pipe",
  });
  expect(await probe.exited).not.toBe(0);
  expect(await Bun.file(outside).exists()).toBe(false);
});

const BWRAP =
  "bwrap: No permissions to create a new namespace, likely because the kernel does not allow non-privileged user namespaces.";

// Docker's default seccomp profile keeps Codex's bwrap from creating a namespace: each command it runs fails
// with this line, and the model reads it as the command's output.
test.each([
  ["a Responses API tool output", { input: [{ type: "function_call_output", output: `${BWRAP}\n` }] }, BWRAP],
  [
    "a failed namespace",
    { input: [{ output: "bwrap: Creating new namespace failed: Operation not permitted" }] },
    "bwrap: Creating new namespace failed: Operation not permitted",
  ],
  ["a plain command output", { input: [{ type: "function_call_output", output: "name: refunds" }] }, undefined],
  ["bwrap named in a prompt", { input: [{ role: "user", content: "what does bwrap do?" }] }, undefined],
])("sandboxRefusal: %s", (_, body, expected) => {
  expect(sandboxRefusal(body)).toBe(expected);
});
