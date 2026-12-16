import { cp, lstat, readlink, rm, stat, symlink } from "node:fs/promises";
import { join, relative } from "node:path";
import { $ } from "bun";

// clonefile(2) copies a whole folder tree on APFS in one call: about a second for 90,000 files, where cp -c
// clones them one by one in 20. The tree shares its blocks with the original until either side writes.
const cloneWhole = async (from: string, to: string): Promise<boolean> => {
  try {
    const { dlopen, FFIType, ptr } = await import("bun:ffi");
    const lib = dlopen("/usr/lib/libSystem.B.dylib", {
      clonefile: { args: [FFIType.cstring, FFIType.cstring, FFIType.u32], returns: FFIType.i32 },
    });
    const [source, target] = [Buffer.from(`${from}\0`), Buffer.from(`${to}\0`)];
    const code = lib.symbols.clonefile(ptr(source), ptr(target), 0);
    lib.close();
    return code === 0;
  } catch {
    return false;
  }
};

// fs.cp on Windows turns a link to a folder into a link to a file, which reads as nothing. So the links come
// after the copy, each with the type of what it points at.
const copyOnWindows = async (from: string, to: string) => {
  const links: string[] = [];
  const filter = async (source: string) => {
    if (!(await lstat(source)).isSymbolicLink()) return true;
    links.push(source);
    return false;
  };
  await cp(from, to, { recursive: true, preserveTimestamps: true, filter });
  for (const source of links) {
    const folder = await stat(source).then(
      (found) => found.isDirectory(),
      () => false,
    );
    await symlink(await readlink(source), join(to, relative(from, source)), folder ? "dir" : "file");
  }
};

// Copies a folder tree to a path that doesn't exist yet, as fast as the file system allows: a clone on APFS,
// shared blocks on Btrfs and XFS. Symlinks stay symlinks, and modification times stay as they were.
export const cloneTree = async (from: string, to: string): Promise<void> => {
  // Bun's shell has its own cp on Windows, and it knows neither -p nor --reflink.
  if (process.platform === "win32") {
    await copyOnWindows(from, to);
    return;
  }
  if (process.platform !== "darwin") {
    await $`cp -pR --reflink=auto ${from} ${to}`.quiet();
    return;
  }
  if (await cloneWhole(from, to)) return;
  await rm(to, { recursive: true, force: true });
  await $`cp -cpR ${from} ${to}`.quiet();
};
