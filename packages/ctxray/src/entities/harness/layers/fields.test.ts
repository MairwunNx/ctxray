import { expect, test } from "bun:test";
import { type FieldKind, KNOWN_FIELDS, suggestField } from "./fields.ts";

test.each<[FieldKind, string, string | undefined]>([
  ["skill", "desciption", "description"],
  ["skill", "descripton", "description"],
  ["skill", "allowed_tools", "allowed-tools"],
  ["skill", "allowedTools", "allowed-tools"],
  ["skill", "Name", "name"],
  ["skill", "when-to-use", "when_to_use"],
  ["skill", "user-invokable", "user-invocable"],
  ["skill", "disable_model_invocation", "disable-model-invocation"],
  ["skill", "path", "paths"],
  ["skill", "glob", "globs"],
  ["skill", "alwaysapply", "alwaysApply"],
  ["cursor-rule", "glob", "globs"],
  ["cursor-rule", "alwaysapply", "alwaysApply"],
  ["cursor-rule", "always_apply", "alwaysApply"],
  ["cursor-rule", "descripton", "description"],
  ["command", "argument_hint", "argument-hint"],
  ["command", "subtasks", "subtask"],
  ["gemini-command", "promt", "prompt"],
  ["gemini-command", "Description", "description"],
])("%s: %s means %s", (kind, field, suggestion) => {
  expect(suggestField(field, KNOWN_FIELDS[kind])).toBe(suggestion);
});

test.each<[FieldKind, string]>([
  ["skill", "description"],
  ["skill", "disallowedTools"],
  ["skill", "tags"],
  ["skill", "owner"],
  ["skill", "category"],
  ["skill", "x"],
  ["cursor-rule", "alwaysApply"],
  ["cursor-rule", "priority"],
  ["command", "allowed-tools"],
  ["gemini-command", "prompt"],
])("%s: %s stays quiet", (kind, field) => {
  expect(suggestField(field, KNOWN_FIELDS[kind])).toBeUndefined();
});
