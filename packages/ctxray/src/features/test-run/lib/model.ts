import type { Capability } from "#entities/harness/index.ts";
import type { HarnessId, Layer } from "#shared/contract/index.ts";
import type { CapturedRequest } from "./captured.ts";
import type { ResolvedLoadout, ResolveRequest } from "./loadout.ts";
import type { ItemSet } from "./rules.ts";
import type { Run, Runs } from "./runs.ts";
import type { Session, SessionRequest } from "./session.ts";

// Each test kind checks one layer of the Loadout Stack. L1 and L2 need no tests: ctxray runs them itself.
export const KIND_LAYERS = {
  resolve: "L3",
  assemble: "L4",
  wire: "L5",
  activate: "L6",
  scenario: "L7",
} as const satisfies Record<string, Layer>;
export type Kind = keyof typeof KIND_LAYERS;

export type TestOptions = {
  requires?: readonly Capability[]; // a harness without one of these skips the test as unsupported
  retries?: number; // runs again after a failure, and a later pass marks the test flaky
  timeout?: number; // milliseconds: 30 s for L3, 120 s for L4–L5, and 300 s per sample for L6–L7
  cwd?: string; // L4–L7: where the harness starts, relative to the project root
  // L6: what the agent gets asked, and how many times.
  prompt?: string;
  positive?: readonly string[];
  negative?: readonly string[];
  // L6: each prompt and what it should load alone, or `null` for nothing. ctxray checks it after the body.
  routes?: Readonly<Record<string, string | readonly string[] | null>>;
  samples?: number;
  turns?: number; // L6 and L7: model turns before ctxray says “that's all”, 2 and 30 by default
  min?: number; // L7: the share of runs that must pass, every one by default
};

export type SuiteOptions = { fixture?: string }; // a project folder, relative to the test file

export type BaseContext = { harness: HarnessId };
export type ResolveContext = BaseContext & {
  resolve: (request?: ResolveRequest | string) => Promise<ResolvedLoadout>;
};
// L4: launch the harness, take its first request. L5: drive a session turn by turn.
export type AssembleContext = BaseContext & { assemble: (request?: SessionRequest) => Promise<CapturedRequest> };
export type WireContext = BaseContext & { session: Session; startSession: (request?: SessionRequest) => Session };
// L6: every run of every prompt. L7: one run at a time, the body checks it.
export type ActivateContext = BaseContext & { runs: Runs };
export type ScenarioContext = BaseContext & { run: Run };
export type ContextOf<K extends Kind> = K extends "resolve"
  ? ResolveContext
  : K extends "assemble"
    ? AssembleContext
    : K extends "wire"
      ? WireContext
      : K extends "activate"
        ? ActivateContext
        : ScenarioContext;

// biome-ignore lint/suspicious/noExplicitAny: a body's context differs per kind, the registry holds them all
export type Body = (context: any) => unknown;

// One registered test. `set` comes from `.each(rules(…))` or `.each(skills(…))`: what it selects depends on the
// harness, so the test turns into one per rule or skill only when the matrix knows the harness.
export type TestDefinition = {
  file: string; // absolute
  suites: readonly string[];
  fixture: string | undefined; // absolute
  name: string;
  key: string; // stable within the suite: snapshots and history hang on it
  kind: Kind;
  options: TestOptions;
  item?: Readonly<Record<string, unknown>>;
  set?: ItemSet;
  body: Body;
};
