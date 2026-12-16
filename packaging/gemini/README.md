# ctxray for Gemini CLI

[ctxray](https://github.com/MairwunNx/ctxray) shows what Claude Code, Codex, Cursor CLI, Gemini CLI, and OpenCode load into a model's context, and tests it in CI. This extension brings it into Gemini CLI:

- `/ctxray-test` runs the project's ctxray tests and explains what failed. Flags go to `ctxray test`: `/ctxray-test --layer L1-L3`.
- The `write-tests` skill teaches Gemini to write `*.ctxray.ts` tests.
- The `ctxray` MCP server gives Gemini `inspect`, `run`, and `diff`, so it can check that a change didn't bloat the context.

Install ctxray first, so `ctxray --version` works in your shell ([Getting Started](https://github.com/MairwunNx/ctxray/wiki/Getting-Started)). Then add the extension and start a new session:

```sh
gemini extensions install https://github.com/MairwunNx/ctxray-gemini
```

The extension carries the version of the ctxray release it came with, and each release tags it, like `v__VERSION__`. `gemini extensions update ctxray` brings the latest one, and `--ref v__VERSION__` pins a release.

ctxray's release workflow builds this repository from [MairwunNx/ctxray](https://github.com/MairwunNx/ctxray), so send issues and pull requests there. The manual: [Claude Code Plugin](https://github.com/MairwunNx/ctxray/wiki/Claude-Code-Plugin#in-gemini-cli).
