# ctxray for Claude Code

The plugin brings [ctxray](https://github.com/MairwunNx/ctxray) into your Claude Code sessions:

- A row above the prompt shows what the context is made of and how much of the window it takes. `/ctxray-loadout` opens the Loadout pane beside the chat: every share with its tokens, the instruction files with their `@` imports, MCP servers, and skills. The numbers come from Claude Code itself, not from ctxray's estimates. The pane needs Claude Code 2.1.286 or newer, an older one skips it.
- `/ctxray` shows what this session loaded into the context: system prompt, tools, rules and why each loaded, skills, MCP servers, with tokens. ctxray's own pieces are listed apart and don't count.
- `/ctxray-test` runs the project's ctxray tests and explains what failed.
- Claude learns to write `*.ctxray.ts` tests, and gets an MCP server with `inspect`, `run`, and `diff`, so it can check that a change didn't bloat the context.

The plugin runs the `ctxray` binary, so install ctxray first and make sure `ctxray --version` works in your shell.

```sh
claude plugin marketplace add MairwunNx/ctxray
claude plugin install ctxray@ctxray
```

The plugin carries the version of the ctxray release it came with. `claude plugin marketplace update ctxray` and `claude plugin update ctxray@ctxray` bring it to the latest release.

Without network access, load the zip from a release: `claude --plugin-dir ctxray-claude-plugin.zip`.

`/ctxray` reads the requests Claude Code writes into the session's transcript. It needs Claude Code 2.1.311 or newer: an older version may not write them, and `/ctxray` then says so.
