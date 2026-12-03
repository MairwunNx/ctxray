import type { ReportCell, ReportFailure, ReportTest } from "#shared/contract/index.ts";
import { plainSubject } from "../digest/subject.ts";
import { type App, harnessTitle } from "./app.ts";
import { forest } from "./charts/forest.ts";
import { type Child, h } from "./dom.ts";

const messageOf = (app: App, failure: ReportFailure) =>
  failure.key ? app.t(failure.key, (failure.params ?? {}) as Record<string, string>) : failure.message;

// The cause in one line: the message and its first labelled values, or the first problem and how many more.
export const causeOf = (app: App, cell: ReportCell): Child => {
  const { failure } = cell;
  if (!failure) return cell.reason ? app.t(`html.reason.${cell.reason}`) : app.t(`status.${cell.status}`);
  const problems = failure.problems ?? [];
  const first = problems[0];
  const text = messageOf(app, failure) || (first ? app.t(first.key, first.params as Record<string, string>) : "");
  return [
    h("span", {}, text),
    failure.lines
      .slice(0, 2)
      .map((line) =>
        h("span", { class: "cause-line" }, h("span", { class: "muted" }, app.t(line.label)), h("code", {}, line.value)),
      ),
    problems.length > 1 && h("span", { class: "muted" }, ` ${app.t("test.more", { count: problems.length - 1 })}`),
  ];
};

const problemsView = (app: App, failure: ReportFailure) =>
  (failure.problems ?? []).length > 0 &&
  h(
    "ul",
    { class: "problems" },
    (failure.problems ?? []).map((problem) =>
      h(
        "li",
        { class: "problem-item" },
        h(
          "div",
          { class: "problem-where" },
          h("span", { class: `sev ${problem.severity}` }),
          problem.path && h("code", { class: "path" }, problem.line ? `${problem.path}:${problem.line}` : problem.path),
          problem.rule &&
            h(
              "a",
              {
                class: "pill link",
                href: app.t("lint.docs", { rule: problem.rule }),
                target: "_blank",
                rel: "noopener",
              },
              problem.rule,
            ),
        ),
        h("p", { class: "problem-text" }, app.t(problem.key, problem.params as Record<string, string>)),
      ),
    ),
  );

// A failure in the reader's language: from its key when ctxray worded it, else as the report holds it.
export const failureView = (app: App, failure: ReportFailure) => {
  const message = messageOf(app, failure);
  return h(
    "div",
    { class: "failure" },
    message && h("p", { class: "failure-message" }, message),
    failure.lines.length > 0 &&
      h(
        "dl",
        { class: "lines" },
        failure.lines.map((line) => [h("dt", {}, app.t(line.label)), h("dd", {}, h("code", {}, line.value))]),
      ),
    problemsView(app, failure),
    failure.where && h("p", { class: "muted" }, h("code", {}, failure.where)),
  );
};

const statsView = (app: App, cell: ReportCell) =>
  cell.stats &&
  forest(
    cell.stats.map((stat) => ({
      label: h("code", {}, plainSubject(stat.subject)),
      rate: stat.rate,
      low: stat.low,
      high: stat.high,
      threshold: stat.threshold,
      verdict: stat.verdict,
      lines: [
        plainSubject(stat.subject),
        app.t("html.runsLoaded", { count: stat.samples, loaded: stat.successes }),
        "min" in stat.threshold ? `min ${stat.threshold.min}` : `max ${stat.threshold.max}`,
        ...(stat.needed ? [app.t("html.needed", { count: stat.needed })] : []),
      ],
    })),
  );

// What each turn of a session brought in, and the context's size after it.
const timelineView = (app: App, cell: ReportCell) =>
  (cell.sessions ?? [])
    .filter((session) => session.timeline.length > 1)
    .map((session) =>
      h(
        "ol",
        { class: "timeline" },
        session.timeline.map((turn) =>
          h(
            "li",
            {},
            h("span", { class: "turn" }, app.t("html.turn", { turn: turn.turn })),
            h("span", { class: "muted" }, app.t("html.tokens", { count: turn.tokens })),
            turn.added.map((id) => h("code", { class: "added" }, `+ ${id}`)),
          ),
        ),
      ),
    );

// One test on one harness: its status, why it was skipped, the failure, the rates, the session's turns.
export const cellDetail = (app: App, cell: ReportCell) =>
  h(
    "div",
    { class: `cell-detail ${cell.status}` },
    h(
      "div",
      { class: "cell-head" },
      h("strong", {}, harnessTitle(app, cell.harness)),
      h("span", { class: `pill ${cell.status}` }, app.t(`status.${cell.status}`)),
      cell.duration > 0 && h("span", { class: "muted" }, app.t("html.ms", { ms: cell.duration })),
    ),
    cell.reason &&
      h(
        "p",
        { class: "muted" },
        app.t(`html.reason.${cell.reason}`),
        cell.missing ? `: ${cell.missing.join(", ")}` : "",
      ),
    cell.failure && failureView(app, cell.failure),
    statsView(app, cell),
    timelineView(app, cell),
  );

export const detailsView = (app: App, test: ReportTest) =>
  h(
    "div",
    { class: "details" },
    test.cells.map((cell) => cellDetail(app, cell)),
  );
