import type { HarnessId } from "#shared/contract/index.ts";

// What a harness does when a project command or skill takes the name of a built-in slash command, read from
// its build (2026-11-28). Hidden, disabled, and feature-flagged built-ins stay out: a clash with one that never
// shows up is no clash. Codex calls skills with `$name` and reads no project commands, so nothing clashes there.
//   hides: yours runs, the built-in stops working (Claude Code; OpenCode's server commands)
//   wins: the built-in runs, yours never does under that name (Cursor CLI's TUI, any case)
//   renames: the built-in keeps the name, yours moves to /workspace.<name> (Gemini CLI)
//   clash: both stay in the TUI, and the way you type picks one (OpenCode's TUI commands)
export type Outcome = "hides" | "wins" | "renames" | "clash";
export type Builtins = {
  outcome: Outcome;
  names: readonly string[];
  aliases?: { outcome: Outcome; names: readonly string[] };
  caseless?: boolean;
  skills?: boolean; // skills are slash commands too
  also?: { outcome: Outcome; names: readonly string[] }; // a second set with another outcome
};

const words = (text: string) => text.trim().split(/\s+/);

export const BUILTINS: Partial<Record<HarnessId, Builtins>> = {
  // 2.1.330: user commands and skills come first, and the first exact, case-sensitive match runs.
  "claude-code": {
    outcome: "hides",
    skills: true,
    names: words(`add-dir advisor auto-mode-setup autocompact branch btw cd chrome clear color compact config copy
      desktop context diff effort exit fast focus help ide init keybindings install-github-app install-slack-app mcp
      memory import mobile model remote-env use-case plugin release-notes reload-plugins reload-skills rename resume
      send-to-project setup-bedrock setup-vertex session skills status statusline stickers theme tui feedback bug
      ultrareview ultraplan rewind security-review terminal-setup scroll-speed restart upgrade usage-credits
      rate-limit-options limit-reset usage insights voice permissions plan powerup privacy-settings goal hooks export
      sandbox login logout design-login passes tasks autofix-pr teleport artifacts team-onboarding radio cloud-plugins
      fork subtask background stop daemon skill-doctor schedule`),
    aliases: {
      outcome: "hides",
      names: words(`reset new settings app quit ios android plugins marketplace name continue remote share checkpoint
        undo update cost stats allowed-tools bashes tp bg routines`),
    },
  },
  // 2026.11.22: built-ins and their aliases come first and match in any case.
  "cursor-cli": {
    outcome: "wins",
    caseless: true,
    skills: true,
    names: words(`model plan ask debug logs update rename clear resume fork summarize rewind vim line-numbers
      show-thinking shell about help feedback open cursor copy-request-id copy-conversation-id logout quit exit mcp
      plugin config copy sandbox bedrock changes commit jobs rule command skills btw full-conversation sync-theme
      context run-everything auto-review setup-terminal`),
    aliases: {
      outcome: "wins",
      names: words(`auto-run smart-auto name title new new-chat newchat continue recent history duplicate clone branch
        compress compact restore undo sh run whoami account settings preferences cli-config clipboard paste commands`),
    },
  },
  // 0.70.0: a project command or skill named like a built-in moves to /workspace.<name>, an alias it simply takes.
  "gemini-cli": {
    outcome: "renames",
    skills: true,
    names: words(`about auth bug bug-memory chat clear commands compress copy corgi docs export-session directory
      editor extensions help footer shortcuts rewind ide init mcp memory model policies privacy quit resume stats theme
      tools settings gemma tasks vim setup-github terminal-setup skills`),
    aliases: { outcome: "hides", names: words("new summarize compact dir statusline exit usage bg background") },
  },
  // 1.19.6: a project command replaces the server's init and review. The TUI's own commands stay beside it.
  opencode: {
    outcome: "hides",
    names: ["init", "review"],
    also: {
      outcome: "clash",
      names: words(`new clear sessions resume continue models mo agents mcps variants connect status help exit quit q
        themes debug rename timeline fork compact summarize undo redo timestamps toggle-timestamps thinking
        toggle-thinking copy export editor skills move diff`),
    },
  },
};
