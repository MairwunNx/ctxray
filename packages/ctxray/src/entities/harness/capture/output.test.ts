import { expect, test } from "bun:test";
import { hideValues } from "#shared/redact/index.ts";
import { readOutput } from "./output.ts";

const stream = (text: string) => new Blob([text]).stream();

// What the harness prints reaches failures and reports: the user's variables it was given stay hidden.
test("a harness's output and events hide the user's variables", async () => {
  const out = readOutput(
    {
      stdout: stream('{"type":"init","url":"http://h/?k=forwarded-1"}\nplain forwarded-1\n'),
      stderr: stream("error: Bearer forwarded-1 refused\n"),
    },
    hideValues(["forwarded-1"]),
  );
  const text = await out.drained();
  expect(text).not.toContain("forwarded-1");
  expect(text).toContain("error: Bearer ⟦redacted:env⟧ refused");
  expect(out.events()).toEqual([{ type: "init", url: "http://h/?k=⟦redacted:env⟧" }]);
});
