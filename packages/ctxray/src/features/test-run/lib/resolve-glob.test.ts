import { expect as bunExpect, describe, test } from "bun:test";
import { expect } from "./expect.ts";
import { CheckFailure } from "./failure.ts";
import { resolveIn } from "./loadout.ts";
import { scopeIn } from "./scope.fixture.ts";
import { inCell } from "./scope.ts";
import { rule } from "./selectors.ts";

const outcome = async (
  harness: "claude-code" | "codex",
  check: (resolve: ReturnType<typeof resolveIn>) => Promise<void>,
) => {
  const scope = await scopeIn(harness);
  try {
    await inCell(scope, () => check(resolveIn(scope)));
    return ["passed"];
  } catch (error) {
    if (!(error instanceof CheckFailure)) throw error;
    return [
      error.key === "expect.failed" ? String(error.params["call"]) : error.key,
      ...error.lines.map((line) => `${line.label}: ${line.value}`),
    ];
  }
};

// A glob in resolve() checks every file it matches on its own, on the payments fixture.
describe("resolve() with a glob", () => {
  test.each<[string, (resolve: ReturnType<typeof resolveIn>) => Promise<void>, string[]]>([
    [
      "every Kotlin file in payments gets the payments rule",
      async (resolve) => expect(await resolve("app/**/payments/**/*.kt")).loads(rule(".claude/rules/payments.md")),
      ["passed"],
    ],
    [
      "every file in payments, the AGENTS.md included, doesn't",
      async (resolve) => expect(await resolve("app/**/payments/**")).loads(rule(".claude/rules/payments.md")),
      [
        "expect(received).loads(rule(.claude/rules/payments.md))",
        "expect.files: app/src/main/kotlin/payments/AGENTS.md, app/src/main/kotlin/payments/CLAUDE.md",
        bunExpect.stringContaining("expect.received:") as unknown as string,
      ],
    ],
    [
      "no Kotlin file outside payments gets it",
      async (resolve) =>
        expect(await resolve({ files: "app/**/*.kt", except: "app/**/payments/**" })).not.loads(
          ".claude/rules/payments.md",
        ),
      ["passed"],
    ],
    [
      ".not fails on the files that do",
      async (resolve) => expect(await resolve({ files: "app/**/*.kt" })).not.loads(".claude/rules/payments.md"),
      [
        'expect(received).not.loads(".claude/rules/payments.md")',
        "expect.files: app/src/main/kotlin/payments/Charge.kt",
        bunExpect.stringContaining("expect.received:") as unknown as string,
      ],
    ],
    [
      "a sample checks some of the files",
      async (resolve) => {
        const loadout = await resolve({ files: "app/**", sample: 2 });
        bunExpect(loadout.files).toHaveLength(2);
      },
      ["passed"],
    ],
    [
      "a sample names how many files it checked",
      async (resolve) =>
        expect(await resolve({ files: "app/**/*.kt", sample: 1 })).not.loads(".claude/rules/kotlin.md"),
      [
        'expect(received).not.loads(".claude/rules/kotlin.md")',
        "expect.files: app/src/main/kotlin/payments/Charge.kt",
        "expect.sampled: 1 / 2",
        bunExpect.stringContaining("expect.received:") as unknown as string,
      ],
    ],
    ["a glob that matches nothing fails", async (resolve) => void (await resolve("nowhere/**")), ["resolve.noFiles"]],
    [
      "a list without a glob is still one read of all its files",
      async (resolve) =>
        expect(
          await resolve({ files: ["app/src/main/kotlin/web/Page.kt", "app/src/main/kotlin/payments/Charge.kt"] }),
        ).loads(".claude/rules/payments.md"),
      ["passed"],
    ],
  ])("%s", async (_, check, expected) => {
    bunExpect(await outcome("claude-code", check)).toEqual(expected);
  });
});

describe("toInclude with a glob", () => {
  test.each<[string, () => void, boolean]>([
    ["a glob any entry matches", () => expect(["app/a/Search.kt", "README.md"]).toInclude("**/a/*.kt"), true],
    ["a glob no entry matches", () => expect(["README.md"]).toInclude("**/*.kt"), false],
    [".not with a glob some entry matches", () => expect(["build.gradle.kts"]).not.toInclude("**/*.gradle.kts"), false],
    ["a glob over entries by path", () => expect([{ path: "app/x.md" }]).toInclude("app/*.md"), true],
  ])("%s", (_, check, passes) => {
    let passed = true;
    try {
      check();
    } catch {
      passed = false;
    }
    bunExpect(passed).toBe(passes);
  });
});
