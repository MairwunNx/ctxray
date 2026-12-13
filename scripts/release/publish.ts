// The loop behind publish-npm.ts, apart from npm so tests can run it. Packages go out in order, @mairwunnx/ctxray
// last, so it never points at a platform package that isn't there. A failed package is tried again: npm's sigstore
// client retries a Rekor request whose answer it lost, and the retry then fails with 409 because the first one did
// land. A fresh publish signs anew and gets its own entry. A version npm already has is skipped, so a run that still
// fails can run again and only publishes what's missing.

export type Package = { path: string; name: string; version: string };
export type Registry = {
  published: (name: string, version: string) => Promise<boolean>;
  publish: (path: string) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  log: (line: string) => void;
};

export const MAIN = "@mairwunnx/ctxray";
export const ATTEMPTS = 3;
const PAUSE_MS = 15_000;

export const ordered = (packages: readonly Package[]) =>
  packages.toSorted((a, b) => Number(a.name === MAIN) - Number(b.name === MAIN));

const publishOne = async ({ path, name, version }: Package, registry: Registry) => {
  for (let attempt = 1; ; attempt++) {
    if (await registry.published(name, version)) {
      registry.log(`${name}@${version} is on npm already`);
      return;
    }
    try {
      await registry.publish(path);
      return;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      registry.log(`${name}@${version} failed on attempt ${attempt} of ${ATTEMPTS}, trying again`);
      await registry.wait(PAUSE_MS * attempt);
    }
  }
};

export const publishAll = async (packages: readonly Package[], registry: Registry) => {
  for (const one of ordered(packages)) await publishOne(one, registry);
};
