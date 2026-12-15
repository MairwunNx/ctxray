import type { Component, LoadoutSnapshot, Provenance, Report } from "#shared/contract/index.ts";

type ReportHarness = Report["harnesses"][number];

export type Part = Component | "framing" | "messages";

// One piece of a context, down to one skill of a listing. `key` names the same piece on every harness.
export type Piece = {
  component: Part;
  key: string;
  label: string;
  tokens: number;
  path?: string | undefined; // the project file it came from
  builtin?: boolean | undefined;
  lostTo?: string | undefined; // an MCP tool the model never gets: the one it gets under the same name
  provenance?: Provenance | undefined;
};

// A captured or a static loadout, as the pieces it holds. ctxray's own plugin stays out, as in every total.
export const piecesOf = (loadout: LoadoutSnapshot): Piece[] => {
  const { provenance, tokens } = loadout;
  const pieces: Piece[] = [
    ...loadout.system.map((section) => ({
      component: "system" as const,
      key: `system:${section.id}`,
      label: section.title ?? section.id.replace(/^system:/, ""),
      tokens: section.tokens,
      provenance: provenance[`system:${section.id}`],
    })),
    ...loadout.rules.map((rule) => ({
      component: "rules" as const,
      key: `rule:${rule.path}`,
      label: rule.path,
      tokens: rule.tokens,
      path: rule.path,
      provenance: provenance[`rule:${rule.path}`] ?? { source: rule.path, reason: rule.reason, evidence: "static" },
    })),
    ...loadout.skills.listed
      .filter((skill) => !skill.own)
      .map((skill) => ({
        component: "skills" as const,
        key: `skill:${skill.name}`,
        label: skill.name,
        tokens: skill.tokens,
        path: skill.path || undefined,
        builtin: skill.builtin,
        provenance:
          provenance[`skill:${skill.name}`] ??
          (skill.path ? { source: skill.path, reason: "listed", evidence: "static" as const } : undefined),
      })),
    ...loadout.skills.loaded
      .filter((skill) => !skill.own)
      .map((skill) => ({
        component: "skills" as const,
        key: `skill-body:${skill.name}`,
        label: `${skill.name} ↧`,
        tokens: skill.tokens,
        path: skill.path || undefined,
        provenance: { source: skill.path, reason: "loaded", evidence: "marker" as const },
      })),
    ...loadout.mcp.tools
      .filter((tool) => !tool.own)
      .map((tool) => ({
        component: "mcp" as const,
        key: `mcp:${tool.server}/${tool.name}`,
        label: `${tool.server}/${tool.name}`,
        tokens: tool.tokens,
        ...(tool.shadowedBy && { lostTo: `${tool.shadowedBy.server}/${tool.shadowedBy.tool}` }),
        provenance: provenance[`mcp:${tool.server}`],
      })),
  ];
  // What only a total knows: the harness's own tools, commands, and an exact count's framing.
  const whole = (component: "tools" | "commands", count = tokens.byComponent[component] ?? 0) =>
    count > 0 && pieces.push({ component, key: component, label: component, tokens: count });
  whole("tools");
  whole("commands");
  if (tokens.framing) pieces.push({ component: "framing", key: "framing", label: "framing", tokens: tokens.framing });
  // The rest is the conversation itself: the prompt and the turns so far.
  const owned = Object.values(tokens.byComponent).reduce((sum, value) => sum + value, 0) + (tokens.framing ?? 0);
  if (tokens.total > owned)
    pieces.push({ component: "messages", key: "messages", label: "messages", tokens: tokens.total - owned });
  return pieces;
};

// The MCP tools the harness sent another server's tool in place of: the model never gets them.
export const lostToolsOf = (loadout: LoadoutSnapshot) =>
  loadout.mcp.tools.flatMap(({ server, name, own, shadowedBy }) =>
    shadowedBy && !own ? [{ tool: `${server}/${name}`, by: `${shadowedBy.server}/${shadowedBy.tool}` }] : [],
  );

// What L3 predicts from the files alone, when no harness ran.
export const predictedPieces = (loadout: NonNullable<ReportHarness["loadout"]>): Piece[] =>
  (Object.entries(loadout.items) as [Component, { id: string; tokens: number }[]][]).flatMap(([component, items]) =>
    items.map((item) => ({
      component,
      key: `${component}:${item.id}`,
      label: item.id,
      tokens: item.tokens,
      path: component === "rules" || component === "skills" ? item.id : undefined,
    })),
  );

// The loadout a harness's screen shows: the captured start, else the prediction.
export const harnessPieces = (harness: ReportHarness) => {
  if (harness.start) return { pieces: piecesOf(harness.start), total: harness.start.tokens.total, captured: true };
  if (harness.loadout)
    return { pieces: predictedPieces(harness.loadout), total: harness.loadout.total, captured: false };
  return undefined;
};
