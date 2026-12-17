import type { RunSummary } from "../../src/core/results";

export interface Group {
  key: string;
  model: string;
  variant: string;
  policy: RunSummary["policy"];
  runs: RunSummary[];
  f1: number;
  f1Min: number;
  f1Max: number;
  precision: number;
  recall: number;
  lawyerEditWords: number;
  compliance: number;
  costPerMatter: number;
  latencyPerMatter: number;
  draftingFindings: number;
  rejectedEdits: number;
  errors: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Group repeats of the same configuration and average them. */
export function groupRuns(runs: RunSummary[]): Group[] {
  const by = new Map<string, RunSummary[]>();
  for (const r of runs) {
    const key = `${r.model}|${r.variant}|${r.policy}`;
    by.set(key, [...(by.get(key) ?? []), r]);
  }
  return [...by.entries()].map(([key, rs]) => {
    const f1s = rs.map((r) => r.summary.f1);
    const matters = rs.flatMap((r) => r.matters);
    return {
      key,
      model: rs[0].model,
      variant: rs[0].variant,
      policy: rs[0].policy,
      runs: rs,
      f1: mean(f1s),
      f1Min: Math.min(...f1s),
      f1Max: Math.max(...f1s),
      precision: mean(rs.map((r) => r.summary.precision)),
      recall: mean(rs.map((r) => r.summary.recall)),
      lawyerEditWords: mean(rs.map((r) => r.summary.lawyerEditWords)),
      compliance: mean(rs.map((r) => (r.compliance.total ? r.compliance.passed / r.compliance.total : 1))),
      costPerMatter: mean(matters.map((m) => m.costUsd)),
      latencyPerMatter: mean(matters.map((m) => m.latencyMs)),
      draftingFindings: mean(rs.map((r) => r.matters.reduce((n, m) => n + m.draftingFindings, 0))),
      rejectedEdits: mean(rs.map((r) => r.matters.reduce((n, m) => n + m.rejectedEdits, 0))),
      errors: rs.reduce((n, r) => n + r.errors.length, 0),
    };
  });
}

/** Decision F1 by a matter's position in its client's history, averaged over clients and repeats. */
export function f1ByPosition(runs: RunSummary[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < 4; i++) {
    const ms = runs.flatMap((r) => r.matters.filter((m) => m.index === i));
    if (ms.length === 0) {
      out.push(null);
      continue;
    }
    // Micro-average the decisions at this position.
    const changes = ms.reduce((n, m) => n + m.metrics.agentChanges + m.metrics.unrequested, 0);
    const correct = ms.reduce((n, m) => n + m.metrics.correctChanges, 0);
    const decisions = ms.reduce((n, m) => n + m.metrics.decisions, 0);
    const matched = ms.reduce((n, m) => n + m.metrics.matched, 0);
    const p = changes ? correct / changes : 1;
    const r = decisions ? matched / decisions : 1;
    out.push(p + r ? (2 * p * r) / (p + r) : 0);
  }
  return out;
}

/** Recall of decisions on later matters (2 to 4), the part memory can actually help with. */
export function laterRecall(runs: RunSummary[]): number {
  const ms = runs.flatMap((r) => r.matters.filter((m) => m.index > 0));
  const decisions = ms.reduce((n, m) => n + m.metrics.decisions, 0);
  return decisions ? ms.reduce((n, m) => n + m.metrics.matched, 0) / decisions : 0;
}
