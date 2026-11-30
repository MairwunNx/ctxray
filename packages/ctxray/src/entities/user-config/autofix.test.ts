import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { AGENT_PATHS, resolveAutofix } from "./autofix.ts";
import { createConfigLoader } from "./load.ts";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const project = (files: Record<string, string>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ctxray-autofix-")));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

// The org's package ships the prompt, a skill, and a CA. The project adds its own words and a model.
const ORG = {
  "node_modules/@rwb/ctxray-config/package.json": JSON.stringify({ name: "@rwb/ctxray-config", main: "index.ts" }),
  "node_modules/@rwb/ctxray-config/index.ts": `export default {
    autofix: {
      upstream: "https://llm-gateway.corp.example",
      apiKeyEnv: "CORP_LLM_TOKEN",
      ca: ["certs/corp.pem"],
      skills: ["skills/style-guide"],
      prompt: { file: "prompt.md", rules: { size: "Keep it under 200 lines." } },
      mcp: { docs: { url: "https://mcp.corp.example" } },
    },
  };`,
  "node_modules/@rwb/ctxray-config/certs/corp.pem": "-----BEGIN CERTIFICATE-----\n",
  "node_modules/@rwb/ctxray-config/prompt.md": "Our style.\n",
  "node_modules/@rwb/ctxray-config/skills/style-guide/SKILL.md": "---\nname: style-guide\n---\n",
};

test("without autofix every default applies", () => {
  expect(resolveAutofix(undefined, "https://gw.example")).toMatchObject({
    harness: "claude-code",
    upstream: "https://gw.example",
    maxFindings: 20,
    maxRounds: 3,
    budget: { tokens: 1_000_000 },
    paths: AGENT_PATHS,
    allowIgnore: false,
    projectConfig: false,
    prompt: { mode: "append", rules: {} },
  });
});

test("paths of an extended config resolve against that config, and the project's settings join them", async () => {
  const root = project({
    ...ORG,
    "ctxray.config.ts": `export default {
      extends: "@rwb/ctxray-config",
      autofix: { model: "claude-opus-5-5", prompt: { text: "Write in Russian." }, budget: { usd: 2 } },
    };`,
  });
  const result = await createConfigLoader(root, {})(undefined, "en");
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  const own = join(root, "node_modules/@rwb/ctxray-config");
  expect(result.config.autofix).toMatchObject({
    model: "claude-opus-5-5",
    upstream: "https://llm-gateway.corp.example",
    apiKeyEnv: "CORP_LLM_TOKEN",
    ca: [join(own, "certs/corp.pem")],
    skills: [join(own, "skills/style-guide")],
    budget: { usd: 2 },
    prompt: { file: join(own, "prompt.md"), text: "Write in Russian.", rules: { size: "Keep it under 200 lines." } },
    mcp: { docs: { url: "https://mcp.corp.example" } },
  });
});

test.each([
  ["a prompt file", `{ prompt: { file: "missing.md" } }`, "config.fileMissing"],
  ["a skill folder", `{ skills: ["skills/missing"] }`, "config.fileMissing"],
  ["a CA file", `{ ca: ["missing.pem"] }`, "config.fileMissing"],
])("%s that doesn't exist stops the config", async (_, autofix, expected) => {
  const root = project({ "ctxray.config.ts": `export default { autofix: ${autofix} };` });
  const result = await createConfigLoader(root, {})(undefined, "en");
  expect(result.ok).toBe(false);
  if (!result.ok)
    expect(result.problems[0]).toMatchObject({ key: expected, params: { file: expect.stringContaining("missing") } });
});

test("a key is a variable's name, never the key itself", async () => {
  const root = project({ "ctxray.config.ts": `export default { autofix: { apiKeyEnv: "sk-ant-123 456" } };` });
  expect((await createConfigLoader(root, {})(undefined, "en")).ok).toBe(false);
});
