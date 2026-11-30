import { dirname } from "node:path";
import { CAPTURE_ADAPTERS } from "#entities/harness/index.ts";
import { locateHarness, openProvisioning, ProvisionFailure } from "#entities/harness-cache/index.ts";
import { LockfileFailure, lockfilePath, readLockfile } from "#entities/lockfile/index.ts";
import { type Config, egressOf, resolveNetwork } from "#entities/user-config/index.ts";
import type { HarnessId } from "#shared/contract/index.ts";
import type { Env } from "#shared/infra/index.ts";
import { AiFailure } from "./failure.ts";

// The executable of the harness that fixes: the build ctxray.lock pins, from the cache or installed into it, or
// the one on PATH when the config says `source: "system"` or the lockfile has none.
export const locateFixer = async (config: Config, env: Env, cwd: string, harness: HarnessId): Promise<string> => {
  const adapter = CAPTURE_ADAPTERS[harness] ?? AiFailure.throw("fix.ai.noAdapter", { harness });
  try {
    const lockPath = lockfilePath(config.files, cwd);
    const lock = await readLockfile(lockPath);
    const provisioning = await openProvisioning({
      project: dirname(lockPath),
      env,
      registry: config.network.registry,
      egress: await egressOf(resolveNetwork(config, env)),
      offline: config.offline,
    });
    const located = await locateHarness(provisioning, {
      harness,
      locked: lock?.harnesses[harness],
      system: config.harnesses[harness]?.source === "system",
      binary: adapter.binary,
      path: env["PATH"] ?? "",
      install: true,
      onProgress: () => {},
    });
    if (located && adapter.runtime && !Bun.which(adapter.runtime, { PATH: env["PATH"] ?? "" })) {
      AiFailure.throw("capture.noRuntime", { harness, runtime: adapter.runtime });
    }
    return located?.binary ?? AiFailure.throw("capture.notInstalled", { harness, binary: adapter.binary });
  } catch (error) {
    if (error instanceof ProvisionFailure) throw new AiFailure(error.key, error.params);
    if (error instanceof LockfileFailure) throw new AiFailure(error.problem.key, error.problem.params);
    throw error;
  }
};
