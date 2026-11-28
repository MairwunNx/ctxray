import { expect, test } from "bun:test";
import type { HarnessId } from "#shared/contract/index.ts";
import type { Inventory, Skill } from "../inventory.ts";
import { descriptions, isShort, similarity } from "./descriptions.ts";

const skill = (name: string, description: string, listed = true): Skill => ({
  name,
  path: `.agents/skills/${name}/SKILL.md`,
  dir: "",
  description,
  listed,
  body: "",
});
const inventory = (harness: HarnessId, skills: Skill[]): Inventory => ({
  harness,
  instructions: [],
  skills,
  commands: [],
  mcp: [],
  problems: [],
});

test.each<[string, boolean]>([
  ["Deploy.", true],
  ["Cut a release.", true],
  ["Review a pull request.", false],
  ["Ревью пул-реквеста по чек-листу команды.", false],
  ["Use when the user asks to migrate a Gradle module to Kotlin DSL.", false],
])("isShort(%j) is %s", (description, short) => {
  expect(isShort(description)).toBe(short);
});

test.each<[string, string, number]>([
  ["Deploy the app to staging", "Deploy the app to staging", 1],
  ["Deploy the app to staging", "Deploy the app to production", 0.67],
  ["Review a pull request", "Write release notes", 0],
])("similarity(%j, %j)", (a, b, expected) => {
  expect(similarity(a, b)).toBeCloseTo(expected, 2);
});

const HARNESSES: HarnessId[] = ["claude-code", "codex", "gemini-cli", "opencode", "cursor-cli"];

test.each(HARNESSES)("%s: a short description warns", (harness) => {
  const found = descriptions(inventory(harness, [skill("release", "Cut a release.")]));
  expect(found.map(({ key }) => key)).toEqual(["lint.shortDescription"]);
});

test.each(HARNESSES)("%s: two skills with nearly the same description warn once", (harness) => {
  const found = descriptions(
    inventory(harness, [
      skill("deploy-web", "Use when deploying the web app to the staging cluster with Helm"),
      skill("deploy-api", "Use when deploying the api app to the staging cluster with Helm"),
      skill("review", "Use when reviewing a pull request against the team checklist"),
    ]),
  );
  expect(found.map(({ key, params }) => `${key} ${params["name"]} ${params["other"]} ${params["percent"]}`)).toEqual([
    "lint.similarDescriptions deploy-api deploy-web 83",
  ]);
});

test.each<[string, Skill[]]>([
  ["a skill the model never lists", [skill("x", "Short.", false)]],
  ["a skill without a description", [skill("x", "")]],
  [
    "one name in two roots",
    [
      skill("deploy", "Deploy the app to the staging cluster"),
      skill("deploy", "Deploy the app to the staging cluster now"),
    ],
  ],
  ["short ones that look alike", [skill("a", "Build the app."), skill("b", "Build the API.")]],
])("quiet: %s", (_, skills) => {
  const found = descriptions(inventory("claude-code", skills)).filter(({ key }) => key === "lint.similarDescriptions");
  expect(found).toEqual([]);
});
