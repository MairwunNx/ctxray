import { checkBroken, collectRuns, judgeScenario, settle } from "./evals.ts";
import { fail } from "./failure.ts";
import { resolveIn } from "./loadout.ts";
import type { TestDefinition } from "./model.ts";
import { checkRoutes } from "./routes.ts";
import type { Cell, RunContext } from "./run.ts";
import { type CellScope, inCell } from "./scope.ts";
import { createSession, type Session, type SessionRequest } from "./session.ts";

// L6 and L7: the samples run first, then the body judges them.
const runEval = async (definition: TestDefinition, cell: Cell, scope: CellScope, context: RunContext) => {
  const evals = context.evals ?? fail("activate.noBackend");
  const runs = await collectRuns(definition, cell.key, scope, evals);
  const base = { ...cell.item, harness: scope.harness };
  if (definition.kind === "activate") {
    checkBroken(runs);
    const { routes } = definition.options;
    await inCell(scope, async () => {
      await definition.body({ ...base, runs });
      if (routes) checkRoutes(runs, routes);
    });
  } else {
    await judgeScenario(runs, scope, definition.options.min, async (run) => {
      await inCell(scope, () => definition.body({ ...base, run }));
    });
  }
  settle(scope);
};

// What a test body gets: its item, and the tools of its layer. Every session it opened ends with it, and a
// session that fails to end (the harness crashed, or reached for the internet) fails the test.
export const runBody = async (
  definition: TestDefinition,
  cell: Cell,
  scope: CellScope,
  context: RunContext,
  signal?: AbortSignal,
) => {
  if (definition.kind === "activate" || definition.kind === "scenario")
    return runEval(definition, cell, scope, context);
  const sessions: Session[] = [];
  // A test out of time ends its harnesses at once: one waiting for a model that's gone can retry for half an hour.
  signal?.addEventListener("abort", () => {
    for (const session of sessions) session.end(true).catch(() => {});
  });
  const open = (request: SessionRequest, probe: boolean) => {
    const session = createSession(
      context.capture,
      scope,
      { ...(definition.options.cwd && { cwd: definition.options.cwd }), ...request },
      probe,
    );
    sessions.push(session);
    return session;
  };
  const startSession = (request: SessionRequest = {}) => open(request, false);
  // L4: the starting context, with the MCP schemas a harness holds back until the model asks.
  const assemble = async (request: SessionRequest = {}) => open(request, true).first();
  const base = { ...cell.item, harness: scope.harness, resolve: resolveIn(scope), assemble, startSession };
  let error: unknown;
  try {
    await inCell(scope, () =>
      definition.body(definition.kind === "wire" ? { ...base, session: startSession() } : base),
    );
  } catch (thrown) {
    error = thrown;
  }
  for (const session of sessions) {
    try {
      await session.end();
    } catch (thrown) {
      error ??= thrown;
    }
  }
  if (error !== undefined) throw error;
};
