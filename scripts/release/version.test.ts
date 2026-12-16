import { expect, test } from "bun:test";
import { VERSIONED, withVersion } from "./version.ts";

const manifest =
  '{\n  "name": "ctxray",\n  "version": "0.1.0",\n  "keywords": ["context", "tokens"],\n  "deps": { "a": { "version": "9.9.9" } }\n}\n';

test("sets the first version and keeps the rest of the file as it was", () => {
  expect(withVersion(manifest, "1.0.0")).toBe(manifest.replace('"0.1.0"', '"1.0.0"'));
});

test.each(["1.0.0-rc.1", "2.3.4"])("writes %s as a JSON string", (version) => {
  expect(JSON.parse(withVersion(manifest, version)).version).toBe(version);
});

test("fails on a file without a version", () => {
  expect(() => withVersion('{ "name": "ctxray" }', "1.0.0")).toThrow('No "version" field to set');
});

test.each(VERSIONED)("%s has a version to set", async (path) => {
  const text = await Bun.file(new URL(`../../${path}`, import.meta.url)).text();
  expect(JSON.parse(withVersion(text, "9.8.7")).version).toBe("9.8.7");
});
