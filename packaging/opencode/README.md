# ctxray for OpenCode

[ctxray](https://github.com/MairwunNx/ctxray) shows what Claude Code, Codex, Cursor CLI, Gemini CLI, and OpenCode load into a model's context, and tests it in CI. This plugin brings it into OpenCode 1.x and 2.x:

- `/ctxray-test` runs the project's ctxray tests and explains what failed. Flags go to `ctxray test`: `/ctxray-test --layer L1-L3`.
- The `write-tests` skill teaches OpenCode to write `*.ctxray.ts` tests.
- The `ctxray` MCP server gives OpenCode `inspect`, `run`, and `diff`, so it can check that a change didn't bloat the context.

Install ctxray first, so `ctxray --version` works in your shell ([Getting Started](https://github.com/MairwunNx/ctxray/wiki/Getting-Started)). Then add the plugin and start a new session:

```sh
opencode plugin @mairwunnx/ctxray-opencode -g      # OpenCode 1.x
opencode plugin add @mairwunnx/ctxray-opencode     # OpenCode 2.x
```

The plugin carries the version of the ctxray release it came with, __VERSION__ here. A server, command, or skill of yours with the same name stays as it is.

ctxray's release workflow builds this package from [packaging/opencode](https://github.com/MairwunNx/ctxray/tree/master/packaging/opencode), so send issues and pull requests there. The manual: [Claude Code Plugin](https://github.com/MairwunNx/ctxray/wiki/Claude-Code-Plugin#in-opencode).
