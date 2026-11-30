import { join } from "node:path";
import { costOf, NO_USAGE, priceOf } from "#entities/proxy/index.ts";
import type { AutofixSettings } from "#entities/user-config/index.ts";
import type { Price } from "#shared/contract/index.ts";
import type { Prompt } from "./prompt.ts";

const TURNS = 12; // a round's turns, each sending the conversation so far
const rough = (text: string) => Math.ceil(text.length / 4);

// A rough range, for --dry-run: at least the prompt and the files it names read once, at most every round
// taking the whole range of turns. The budget caps both.
export const estimate = async (
  work: string,
  prompt: Prompt,
  paths: readonly string[],
  settings: AutofixSettings,
  model: string,
  prices: Readonly<Record<string, Price>>,
) => {
  const files = await Promise.all(
    [...new Set(paths)].map((path) =>
      Bun.file(join(work, path))
        .text()
        .catch(() => ""),
    ),
  );
  const once = rough(prompt.system) + rough(prompt.prompt) + files.reduce((sum, text) => sum + rough(text), 0);
  const cap = settings.budget.tokens ?? Number.POSITIVE_INFINITY;
  const low = Math.min(once * 2, cap);
  const high = Math.min(once * TURNS * settings.maxRounds, cap);
  const price = priceOf(model, prices);
  const usd = (tokens: number) => costOf({ ...NO_USAGE, input: tokens * 0.9, output: tokens * 0.1 }, price);
  const [cheap, dear] = [usd(low), usd(high)];
  return {
    tokens: [low, high] as [number, number],
    budget: settings.budget,
    ...(cheap !== undefined && dear !== undefined && { usd: [cheap, dear] as [number, number] }),
  };
};
