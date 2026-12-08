import { $ } from "bun";
import { check, type DoctorCheck } from "./model.ts";

// Whether this process may create a user namespace, as bubblewrap does: undefined without `unshare` to try.
export const tryNamespace = async (): Promise<boolean | undefined> => {
  const unshare = Bun.which("unshare");
  if (unshare === null) return undefined;
  return (await $`${unshare} -Ur true`.quiet().nothrow()).exitCode === 0;
};

// Codex runs each command in bubblewrap on Linux. Docker's default seccomp profile forbids the user namespace
// bubblewrap needs, and then no command of Codex runs: L5 and up fail on skills that are fine.
export const namespaceChecks = async (
  os: string = process.platform,
  attempt: () => Promise<boolean | undefined> = tryNamespace,
): Promise<DoctorCheck[]> => {
  if (os !== "linux") return [];
  const answer = await attempt();
  if (answer === undefined) return [];
  return [answer ? check("ok", "doctor.userNamespaces") : check("warning", "doctor.noUserNamespaces")];
};
