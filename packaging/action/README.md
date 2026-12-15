# ctxray action

[ctxray](https://github.com/MairwunNx/ctxray) shows what Claude Code, Codex, Cursor, Gemini CLI, and OpenCode load into a model's context, and tests it in CI. This action installs ctxray, caches the harnesses your `ctxray.lock` pins, and runs `ctxray test`:

```yaml
- uses: actions/checkout@v7
- uses: MairwunNx/ctxray-action@v__VERSION__
```

| Input | Default | What it does |
| --- | --- | --- |
| `version` | the action's version | The ctxray version, like `0.2.0` |
| `args` | `test` | What to run: `test --layer L1-L3`, `inspect`, `diff --base origin/master` |
| `working-directory` | `.` | The project's folder |
| `cache` | `true` | Cache the harnesses between runs |
| `download-base` | GitHub Releases | Where the releases live, for a mirror |
| `fix` | `false` | Run `ctxray fix` after the run: suggestions on a pull request, a pull request from `ctxray/fix` on the default branch, the `ctxray-fix` patch artifact when the token can't write. Needs `contents: write` and `pull-requests: write` |
| `fix-commit` | `false` | On a pull request, commit the fixes to its branch instead of suggesting them |
| `fix-ai` | `false` | Let a harness fix what needs the meaning of the text too, with `ctxray fix --ai` and the `autofix` section of your config. Put the key in the step's `env` under the name `autofix.apiKeyEnv` gives |
| `fix-args` | none | More arguments for `ctxray fix`, like `--harness codex` |
| `token` | `github.token` | The token `fix` reviews, pushes, and opens pull requests with |

On a pull request, `ctxray diff` shows what the change adds to the agent's context:

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
- uses: MairwunNx/ctxray-action@v__VERSION__
  with:
    args: diff --base origin/${{ github.base_ref }}
```

## Versions

The action installs the ctxray of its own version: `@v__VERSION__` installs ctxray __VERSION__. A major tag like `@v1` follows the newest release of that major version. Pin an exact tag when you want CI to change only on your say, or set `version` to install another ctxray than the action's own.

These stay the same within a major version: the inputs and their defaults, `ctxray` on `PATH` for the steps after the action, the step failing when ctxray fails, the `ctxray-fix` artifact (`ctxray-fix-<job>-<index>` in a matrix), and the `ctxray/fix` branch. A minor version may add an input.

This repository holds the action only. Issues and changes go to [MairwunNx/ctxray](https://github.com/MairwunNx/ctxray), and the [CI Integration](https://github.com/MairwunNx/ctxray/wiki/CI-Integration) page of the manual covers the rest.
