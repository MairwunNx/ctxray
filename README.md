# ctxray

<p align="center">
  <a href="https://github.com/MairwunNx/ctxray/actions/workflows/ci.yml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/MairwunNx/ctxray/ci.yml?branch=master&label=build"></a>
  <a href="https://www.npmjs.com/package/@mairwunnx/ctxray"><img alt="npm" src="https://img.shields.io/npm/v/@mairwunnx/ctxray"></a>
  <a href="https://github.com/MairwunNx/ctxray/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/MairwunNx/ctxray"></a>
  <a href="https://github.com/MairwunNx/ctxray/blob/master/LICENSE"><img alt="License" src="https://img.shields.io/github/license/MairwunNx/ctxray"></a>
</p>

**ctxray** is an X-ray for agent harnesses. It shows what Claude Code, Codex, Cursor, Gemini CLI, or OpenCode load into the model: rules, skills, MCP tools, the system prompt, and the tokens each one costs. The same checks run in CI, so a broken rule never reaches your team.

[Русская версия](https://github.com/MairwunNx/ctxray/blob/master/README.RU.md)

<p align="center"><img alt="ctxray inspect shows what Claude Code loads for a payments file, then ctxray test catches that Codex never reads the nested AGENTS.md" src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/inspect.gif" width="900"></p>

> [!NOTE]
> Until 1.0, a minor version may change the config and the test API. [CHANGELOG.md](https://github.com/MairwunNx/ctxray/blob/master/CHANGELOG.md) names every such change.

## What it does

- **Shows what the agent loaded.** `ctxray inspect` lists the rules, skills, MCP servers and their tools, commands, and the system prompt that the agent uses in this repository.
- **Counts the tokens of each piece.** Estimates are marked ≈. Counts are exact when the model provider counts them.
- **Explains why each piece loaded.** It was always on, a file path matched, or the model asked for it.
- **Tests the setup.** `*.ctxray.ts` files read like Bun or Vitest tests: “payment rules load for payment code”, “the context stays under 25k tokens”, “this prompt picks the refunds skill”.
- **Runs one test on every agent.** The same test runs against each harness you use, so you don't copy it per tool.
- **Measures skill selection.** A prompt runs a few dozen times against a real model, and ctxray reports how often the skill loaded, with a confidence interval. Record the answers once, and every merge request replays them without a model call.
- **Compares merge requests.** `ctxray diff` compares with the main branch, for example: a new MCP server with 14 tools, or a rule that grew by 6k tokens.
- **Works inside Claude Code.** The plugin's `/ctxray` shows what the current session loaded, and `/ctxray-test` runs the tests. Claude can also check its own change for context bloat through ctxray's MCP server.
- **Enforces your organisation's policies.** Token limits, banned MCP servers, and a required AGENTS.md are checked on every merge request, without a model call.
- **Works behind a corporate network.** LLM gateways, proxies, your own CA certificates, and internal npm registries are supported.
- **Hides secrets.** API keys, tokens, emails, phone and card numbers are redacted before anything is written to disk.
- **Writes reports for people and for CI.** A live terminal view, an HTML report, JUnit, Allure, JSON, and a Markdown summary for the merge request.
- **Speaks English and Russian.** It picks your system's language, or the one you pass with `--lang`.

## The Loadout Stack

ctxray checks your agent setup in seven layers, from cheap to expensive. L1 to L3 only read files, so they finish in milliseconds on every commit. L4 and L5 launch the agent against a mock model and spend no tokens. Only L6 and L7 call a real model, or replay answers you recorded once.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/loadout-stack-dark.svg">
  <img alt="The Loadout Stack: L1 Lint, L2 Policy, and L3 Resolve read files. L4 Assemble and L5 Wire launch the agent with a mock model. L6 Activate and L7 Scenario ask a model." src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/loadout-stack-light.svg">
</picture>

The [Loadout Stack](https://github.com/MairwunNx/ctxray/wiki/The-Loadout-Stack) page explains each layer with examples.

## Supported agents

ctxray reads each agent's files without launching it. Where the agent allows it, ctxray also launches the agent and records its requests to the model, or records a session you run yourself. The picture below shows which layers work for which agent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/harness-support-dark.svg">
  <img alt="L1 to L3 work for every harness. L4 to L7 launch the harness, so they work for Claude Code, Codex, Gemini CLI, and OpenCode, and for Cursor CLI as an experiment." src="https://raw.githubusercontent.com/MairwunNx/ctxray/master/docs/images/harness-support-light.svg">
</picture>

## Install

ctxray is one executable with nothing else to install. Copy the line for your system.

macOS and Linux:

```sh
curl -fsSL https://github.com/MairwunNx/ctxray/releases/latest/download/install.sh | sh
```

Windows, in PowerShell:

```powershell
irm https://github.com/MairwunNx/ctxray/releases/latest/download/install.ps1 | iex
```

Or try it in your project without installing anything:

```sh
npx @mairwunnx/ctxray inspect
```

<details>
<summary>npm, Homebrew, Scoop, Docker</summary>

Pin it in a project, so the team and CI run the same version:

```sh
npm install --save-dev @mairwunnx/ctxray
```

Homebrew:

```sh
brew install mairwunnx/tap/ctxray
```

Scoop:

```powershell
scoop bucket add mairwunnx https://github.com/MairwunNx/scoop-bucket
scoop install mairwunnx/ctxray
```

Docker, in the project folder:

```sh
docker run --rm -v "$PWD:/work" ghcr.io/mairwunnx/ctxray inspect
docker run --rm --security-opt seccomp=unconfined -v "$PWD:/work" ghcr.io/mairwunnx/ctxray test
```

Codex runs its commands in a sandbox of its own, and Docker's default seccomp profile doesn't let it start: `--security-opt seccomp=unconfined` lets Codex run its sandbox. `ctxray doctor` checks this inside the container.

</details>

[Getting Started](https://github.com/MairwunNx/ctxray/wiki/Getting-Started) covers mirrors, Alpine, and offline machines. 1 GB of memory runs every layer on every harness, one session at a time. The [system requirements](https://github.com/MairwunNx/ctxray/wiki/Getting-Started#system-requirements) list each harness, and what running sessions side by side adds.

## Get started

1. See what your agents load in this repository:

   ```sh
   npx @mairwunnx/ctxray inspect
   ```

2. Create a config and an example test:

   ```sh
   ctxray init
   ```

   It writes `ctxray.config.ts` with Claude Code and Codex, and `ctxray/loadout.ctxray.ts`, a test that checks each one loads its root rules file. Your editor gets the types after `npm install -D @mairwunnx/ctxray`, but ctxray runs the tests without it.

3. Run the tests:

   ```sh
   ctxray test
   ```

   Layers L1–L3 need nothing else. L4 launches the agents you have on your `PATH`.

4. Pin the agents' versions, so CI runs the same builds as you, and commit `ctxray.lock`:

   ```sh
   ctxray harness add claude-code codex
   ```

5. Run the tests in CI. On GitHub:

   ```yaml
   - uses: actions/checkout@v7
   - uses: MairwunNx/ctxray-action@v0
   ```

   On GitLab, include the template from the release:

   ```yaml
   include:
     - remote: https://github.com/MairwunNx/ctxray/releases/latest/download/ctxray.gitlab-ci.yml

   ctxray:
     extends: .ctxray
   ```

6. Add the plugin to Claude Code:

   ```sh
   claude plugin marketplace add MairwunNx/ctxray
   claude plugin install ctxray@ctxray
   ```

   `/ctxray` shows what your current session loaded, and `/ctxray-test` runs the tests.

## Documentation

The [wiki](https://github.com/MairwunNx/ctxray/wiki) holds the manual:

- [Writing Tests](https://github.com/MairwunNx/ctxray/wiki/Writing-Tests): the test API, from one rule to a hundred prompts.
- [Configuration](https://github.com/MairwunNx/ctxray/wiki/Configuration) and [Policies](https://github.com/MairwunNx/ctxray/wiki/Policies): every setting, and your organisation's rules.
- [Harnesses](https://github.com/MairwunNx/ctxray/wiki/Harnesses): which files each agent reads, and how ctxray finds out.
- [CI Integration](https://github.com/MairwunNx/ctxray/wiki/CI-Integration) and [Enterprise](https://github.com/MairwunNx/ctxray/wiki/Enterprise): GitHub, GitLab, gateways, proxies, and closed networks.

## Related projects

- **[Feature-Action Architecture](https://github.com/MairwunNx/Feature-Action-Architecture)** – the architecture ctxray's code follows.
- **[Allay AI](https://allay.chat)** – an AI helper for Minecraft servers that answers players from their real game.

## Notes

- **AI-generated code.** AI agents wrote much of the code.
- **No telemetry.** ctxray sends nothing about you. It talks only to the model provider or gateway you configure, and only in tests that launch an agent.
- **License.** MIT.

Made by Pavel Erokhin (Павел Ерохин), aka mairwunnx.
