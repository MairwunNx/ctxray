import { stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

// The parse of the dotenv package Gemini CLI bundles: `export`, quotes, and comments, the last line of a name wins.
const LINE =
  /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/gm;

export const parseDotenv = (text: string): Record<string, string> => {
  const values: Record<string, string> = {};
  for (const [, name = "", raw = ""] of text.replace(/\r\n?/g, "\n").matchAll(LINE)) {
    const value = raw.trim();
    const unquoted = value.replace(/^(['"`])([\s\S]*)\1$/gm, "$2");
    values[name] = value.startsWith('"') ? unquoted.replace(/\\n/g, "\n").replace(/\\r/g, "\r") : unquoted;
  }
  return values;
};

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

// Gemini CLI's findEnvFile for a trusted folder, which the run's copy is: the first .gemini/.env or .env from
// the cwd up to the root, then ~/.gemini/.env and ~/.env (0.72.1).
const envFile = async (cwd: string, home: string) => {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    for (const file of [join(dir, ".gemini", ".env"), join(dir, ".env")]) if (await exists(file)) return file;
    if (dirname(dir) === dir) break;
  }
  for (const file of [join(home, ".gemini", ".env"), join(home, ".env")]) if (await exists(file)) return file;
  return undefined;
};

// The variables Gemini CLI adds to its environment before it reads settings. One the process has wins.
export const geminiDotenv = async (cwd: string, home: string): Promise<Record<string, string>> => {
  const file = await envFile(cwd, home);
  if (file === undefined) return {};
  return parseDotenv(
    await Bun.file(file)
      .text()
      .catch(() => ""),
  );
};
