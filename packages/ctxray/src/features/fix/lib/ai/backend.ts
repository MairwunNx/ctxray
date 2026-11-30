import {
  createConversation,
  createForward,
  createRelay,
  createSpend,
  credentialsFor,
  type Protocol,
  roughTokens,
} from "#entities/proxy/index.ts";
import type { AutofixSettings } from "#entities/user-config/index.ts";
import type { Budget, Price } from "#shared/contract/index.ts";
import type { Egress, Env } from "#shared/infra/index.ts";
import type { Cassette } from "./cassette.ts";
import { AiFailure } from "./failure.ts";

export type Meter = { refuse: () => string | undefined; tokens: () => number; usd: () => number | undefined };

// ${NAME} in a header takes the variable's value. A variable that isn't set stops the run, by its name only.
export const expandHeaders = (headers: Readonly<Record<string, string>>, env: Env) =>
  Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      value.replace(
        /\$\{(\w+)\}/g,
        (_, variable: string) => env[variable] ?? AiFailure.throw("fix.ai.noVariable", { name: variable }),
      ),
    ]),
  );

// The key comes from the variable `apiKeyEnv` names, in the header each protocol takes it in.
const keyEnv = (settings: AutofixSettings, env: Env): Env => {
  if (settings.apiKeyEnv === undefined) return env;
  const key = env[settings.apiKeyEnv];
  if (!key) AiFailure.throw("fix.ai.noKey", { name: settings.apiKeyEnv });
  return { ...env, CTXRAY_UPSTREAM_KEY: key };
};

// A real model through the upstream. The spend counts every answer, and a spent budget refuses the next request.
// The key and the headers get read once a model is about to run: --dry-run needs neither.
export const realBackend = (settings: AutofixSettings, env: Env, egress: Egress, prices: Record<string, Price>) => {
  const spend = createSpend(settings.budget, prices);
  const credentials = () => ({ keys: keyEnv(settings, env), extra: expandHeaders(settings.headers, env) });
  let forward: ReturnType<typeof createForward> | undefined;
  const forwardOf = (keys: Env, extra: Record<string, string>) =>
    createForward({
      upstream: settings.upstream,
      egress,
      headers: (protocol: Protocol, sent: Headers) => ({
        ...credentialsFor(protocol, keys, sent.get("anthropic-beta")),
        ...extra,
      }),
      onAnswer: (exchange, answer) => spend.add(exchange, answer),
    });
  // Throws before anything runs when the key or a header's variable is missing.
  const check = () => {
    const { keys, extra } = credentials();
    forward = forwardOf(keys, extra);
  };
  const meter: Meter = {
    refuse: spend.refuse,
    tokens: () => {
      const { usage } = spend.total();
      return usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
    },
    usd: () => (spend.total().unpriced.length > 0 ? undefined : spend.total().cost),
  };
  const open = () => {
    if (!forward) check();
    const relay = createRelay(forward as ReturnType<typeof createForward>, { maxTurns: 200, refuse: spend.refuse });
    return { handler: relay.handler, turn: relay.turn, answer: () => {}, finish: () => {} };
  };
  return { kind: "real" as const, meter, open, check };
};

// The mock model: answers with the edits of a cassette, round by round. Tokens count roughly, from the requests,
// so a budget stops a mock run as it stops a real one.
export const mockBackend = (cassette: Cassette, budget: Budget) => {
  let tokens = 0;
  const meter: Meter = {
    refuse: () =>
      budget.tokens !== undefined && tokens >= budget.tokens
        ? `the run's budget of ${budget.tokens} tokens is spent`
        : undefined,
    tokens: () => tokens,
    usd: () => 0,
  };
  const open = () =>
    createConversation((exchange) => {
      if (exchange.position !== undefined) tokens += roughTokens(exchange.body);
    });
  return { kind: "mock" as const, meter, open, cassette };
};

export type Backend = ReturnType<typeof realBackend> | ReturnType<typeof mockBackend>;
