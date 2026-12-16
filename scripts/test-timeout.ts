import { setDefaultTimeout } from "bun:test";

// The CLI tests start git and ctxray itself, which on a Windows runner takes longer than the default 5 seconds.
// bunfig.toml has no key for it, so this file sets it before every test file.
setDefaultTimeout(30_000);
