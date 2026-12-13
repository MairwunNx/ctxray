import { describe, expect, test } from "bun:test";
import { ATTEMPTS, type Package, publishAll, type Registry } from "./publish.ts";

const pkg = (name: string): Package => ({ path: `${name}.tgz`, name, version: "1.0.0" });
const PACKAGES = [pkg("@mairwunnx/ctxray"), pkg("@mairwunnx/ctxray-linux-x64"), pkg("@mairwunnx/ctxray-windows-x64")];

// A registry that holds `onNpm` and fails the first `failures[name]` publishes of a package.
const fake = (failures: Record<string, number> = {}, onNpm: string[] = []) => {
  const calls: string[] = [];
  const waits: number[] = [];
  const registry: Registry = {
    published: async (name) => onNpm.includes(name),
    publish: async (path) => {
      const name = path.replace(".tgz", "");
      calls.push(name);
      if ((failures[name] ?? 0) > 0) {
        failures[name] = (failures[name] ?? 0) - 1;
        throw new Error(`TLOG_CREATE_ENTRY_ERROR for ${name}`);
      }
      onNpm.push(name);
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    log: () => {},
  };
  return { registry, calls, waits, onNpm };
};

describe("publishAll", () => {
  test("publishes the platform packages before @mairwunnx/ctxray", async () => {
    const { registry, calls } = fake();
    await publishAll(PACKAGES, registry);
    expect(calls).toEqual(["@mairwunnx/ctxray-linux-x64", "@mairwunnx/ctxray-windows-x64", "@mairwunnx/ctxray"]);
  });

  test.each([1, ATTEMPTS - 1])("publishes every package after %i failed attempts of one", async (failed) => {
    const { registry, onNpm, waits } = fake({ "@mairwunnx/ctxray-windows-x64": failed });
    await publishAll(PACKAGES, registry);
    expect(onNpm.toSorted()).toEqual(PACKAGES.map((one) => one.name).toSorted());
    expect(waits).toHaveLength(failed);
  });

  test("stops before @mairwunnx/ctxray when a platform package fails every attempt", async () => {
    const { registry, calls, onNpm } = fake({ "@mairwunnx/ctxray-windows-x64": ATTEMPTS });
    await expect(publishAll(PACKAGES, registry)).rejects.toThrow("TLOG_CREATE_ENTRY_ERROR");
    expect(calls.filter((name) => name === "@mairwunnx/ctxray-windows-x64")).toHaveLength(ATTEMPTS);
    expect(onNpm).not.toContain("@mairwunnx/ctxray");
  });

  test("a second run publishes only what the first left out", async () => {
    const onNpm = ["@mairwunnx/ctxray-linux-x64"];
    const { registry, calls } = fake({}, onNpm);
    await publishAll(PACKAGES, registry);
    expect(calls).toEqual(["@mairwunnx/ctxray-windows-x64", "@mairwunnx/ctxray"]);
  });

  test("skips the retry of a package that reached npm despite the error", async () => {
    const { registry, calls, onNpm } = fake();
    const publish = registry.publish;
    registry.publish = async (path) => {
      await publish(path);
      if (path.includes("linux")) throw new Error("socket hang up");
    };
    await publishAll(PACKAGES, registry);
    expect(calls.filter((name) => name.includes("linux"))).toHaveLength(1);
    expect(onNpm).toContain("@mairwunnx/ctxray");
  });
});
