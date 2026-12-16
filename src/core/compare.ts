// Compares the agent's draft with the lawyer's final and turns the differences
// into signals, memory proposals and regression tests.
//
// The unit of comparison is the lawyer's decision, written as an assertion on a
// clause ("liability cap: 6 months of fees"), not the wording, because two
// correct redlines rarely use the same words. For each decision the agent either
// matched it, took a different position (conflict), or left the counterparty's
// term in place (missed). Changes the agent made that the lawyer undid are
// counted separately as unrequested.

import type {
  AgentDraft,
  Assertion,
  Clause,
  ClauseComparison,
  ClauseOutcome,
  Decision,
  DecisionResult,
  FeatureValue,
  Matter,
  MatterComparison,
  MatterMetrics,
  MemoryItem,
  MemoryProposal,
  RegressionTest,
  Signal,
  UnrequestedChange,
} from "./types";
import {
  FEATURES,
  assertionKey,
  describeAssertion,
  evaluateAssertion,
  extractFromClause,
  extractFromDocument,
  featureLabel,
  formatValue,
  satisfies,
  valuesEqual,
} from "./features";
import { normalize } from "./text";
import { redlineDiff, redlineSize } from "./diff";
import { applicableMemory, effectiveMemory } from "./audit";

const byId = (clauses: Clause[]) => new Map(clauses.map((c) => [c.id, c]));

export function clauseOutcome(original: string, agent: string, lawyer: string): ClauseOutcome {
  const o = normalize(original);
  const a = normalize(agent);
  const l = normalize(lawyer);
  const agentChanged = a !== o;
  const lawyerChanged = l !== o;
  if (!agentChanged && !lawyerChanged) return "untouched";
  if (agentChanged && l === a) return "kept";
  if (agentChanged && l === o) return "reverted";
  if (agentChanged) return "modified";
  return "missed";
}

export function compareClauses(original: Clause[], agent: Clause[], lawyer: Clause[], refs: Record<string, string[]> = {}): ClauseComparison[] {
  const A = byId(agent);
  const L = byId(lawyer);
  return original.map((o) => {
    const a = A.get(o.id)?.text ?? o.text;
    const l = L.get(o.id)?.text ?? o.text;
    return { clause: o.id, heading: o.heading, outcome: clauseOutcome(o.text, a, l), original: o.text, agent: a, lawyer: l, memoryRefs: refs[o.id] ?? [] };
  });
}

function valueOf(clauses: Clause[], a: Assertion, clause: string): FeatureValue | null {
  if (a.kind === "phrase") return evaluateAssertion(clauses, a, clause).actual;
  return extractFromDocument(clauses, a.feature, clause).value;
}

export function evaluateDecisions(
  matter: Pick<Matter, "original" | "lawyerFinal">,
  draft: Clause[],
  decisions: Decision[],
  refs: Record<string, string[]>,
  memory: MemoryItem[],
): DecisionResult[] {
  return decisions.map((d) => {
    const a = d.assertion;
    const originalValue = valueOf(matter.original, a, d.clause);
    const agentValue = valueOf(draft, a, d.clause);
    const lawyerValue = valueOf(matter.lawyerFinal, a, d.clause);
    let outcome: DecisionResult["outcome"];
    if (a.kind === "phrase") {
      outcome = evaluateAssertion(draft, a, d.clause).pass ? "matched" : "missed";
    } else if (satisfies(a.op, a.value, agentValue)) {
      outcome = "matched";
    } else if (agentValue !== null && !valuesEqual(agentValue, originalValue)) {
      outcome = "conflict";
    } else {
      outcome = "missed";
    }
    const key = assertionKey(a);
    const covering = memory.filter((m) => assertionKey(m.assertion) === key).map((m) => m.id);
    return { decision: d, outcome, originalValue, agentValue, lawyerValue, agentRefs: refs[d.clause] ?? [], coveringMemory: covering };
  });
}

/** Terms the agent changed in a clause where the lawyer kept the counterparty's wording on that term. */
export function unrequestedChanges(original: Clause[], agent: Clause[], lawyer: Clause[], decisions: Decision[], refs: Record<string, string[]>): UnrequestedChange[] {
  const A = byId(agent);
  const L = byId(lawyer);
  const decided = new Set(decisions.filter((d) => d.assertion.kind === "feature").map((d) => `${d.clause}|${(d.assertion as { feature: string }).feature}`));
  const decidedFeatures = new Set(decisions.filter((d) => d.assertion.kind === "feature").map((d) => (d.assertion as { feature: string }).feature));
  const out: UnrequestedChange[] = [];
  for (const o of original) {
    const a = A.get(o.id);
    const l = L.get(o.id);
    if (!a || normalize(a.text) === normalize(o.text)) continue;
    for (const f of FEATURES) {
      if (!f.appliesTo(o) && !f.appliesTo(a)) continue;
      if (decided.has(`${o.id}|${f.key}`) || decidedFeatures.has(f.key)) continue;
      const ov = extractFromClause(o, f.key);
      const av = extractFromClause(a, f.key);
      const lv = l ? extractFromClause(l, f.key) : ov;
      if (!valuesEqual(av, ov) && valuesEqual(lv, ov) && !(f.presence && ov === null && av === false)) {
        out.push({ clause: o.id, feature: f.key, originalValue: ov, agentValue: av, agentRefs: refs[o.id] ?? [] });
      }
    }
  }
  return out;
}

/**
 * Derive decisions from a lawyer's final when no gold labels exist (uploaded
 * files): every term whose value differs between the original and the final.
 */
export function deriveDecisions(original: Clause[], final: Clause[]): Decision[] {
  const F = byId(final);
  const out: Decision[] = [];
  for (const o of original) {
    const f = F.get(o.id);
    if (!f || normalize(f.text) === normalize(o.text)) continue;
    let found = false;
    for (const def of FEATURES) {
      if (!def.appliesTo(o) && !def.appliesTo(f)) continue;
      const ov = def.extract(o.text);
      const fv = def.extract(f.text);
      if (fv === null || valuesEqual(ov, fv)) continue;
      found = true;
      out.push({
        id: `${o.id}:${def.key}`,
        clause: o.id,
        assertion: { kind: "feature", feature: def.key, op: "eq", value: fv },
        scope: "standing",
        note: `${featureLabel(def.key)} changed from ${formatValue(def.key, ov)} to ${formatValue(def.key, fv)}.`,
      });
    }
    if (!found) {
      const inserted = redlineDiff(o.text, f.text)
        .filter((s) => s.type === "insert")
        .map((s) => s.text.trim())
        .filter((t) => t.length > 0)
        .sort((x, y) => y.length - x.length)[0];
      if (inserted) {
        const words = inserted.split(/\s+/).slice(0, 8).join(" ");
        out.push({
          id: `${o.id}:wording`,
          clause: o.id,
          assertion: { kind: "phrase", label: `Clause ${o.id} says "${words}"`, pattern: words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), clauseHint: undefined, expect: true },
          scope: "standing",
          note: `Wording added in ${o.heading || `clause ${o.id}`} that no typed check covers.`,
        });
      }
    }
  }
  return out;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

function memoryValue(m: MemoryItem): FeatureValue | null {
  return m.assertion.kind === "feature" ? m.assertion.value : null;
}

export function buildSignals(matter: Matter, results: DecisionResult[], unrequested: UnrequestedChange[], memory: MemoryItem[]): Signal[] {
  const signals: Signal[] = [];
  const mem = new Map(memory.map((m) => [m.id, m]));
  for (const r of results) {
    const d = r.decision;
    const feature = d.assertion.kind === "feature" ? d.assertion.feature : undefined;
    const coverId = r.agentRefs.find((id) => r.coveringMemory.includes(id)) ?? r.coveringMemory[0];
    const cover = coverId ? mem.get(coverId) : undefined;
    const coverAgrees = cover
      ? cover.assertion.kind === "feature" && d.assertion.kind === "feature"
        ? satisfies(cover.assertion.op, cover.assertion.value, d.assertion.value)
        : cover.assertion.kind === "phrase" && d.assertion.kind === "phrase"
          ? cover.assertion.expect === d.assertion.expect
          : true
      : false;
    const base = { matterId: matter.id, clause: d.clause, feature, decisionId: d.id, from: r.agentValue, to: r.lawyerValue };
    if (d.explicit) {
      signals.push({ ...base, id: nextId("sig"), type: "instruction", memoryId: cover?.id, summary: `${matter.lawyer} asked to remember: ${describeAssertion(d.assertion)}.` });
      continue;
    }
    if (r.outcome === "matched") continue;
    if (cover && !coverAgrees) {
      signals.push({
        ...base,
        id: nextId("sig"),
        type: "override",
        memoryId: cover.id,
        from: memoryValue(cover) ?? r.agentValue,
        summary: `${matter.lawyer} overrode ${cover.id} ("${cover.text}") in clause ${d.clause}: ${describeAssertion(d.assertion)}.`,
      });
    } else if (cover && r.outcome === "missed") {
      signals.push({ ...base, id: nextId("sig"), type: "ignored-memory", memoryId: cover.id, summary: `Memory ${cover.id} covered clause ${d.clause} but the draft did not apply it (${describeAssertion(cover.assertion)}).` });
    } else if (cover && r.outcome === "conflict") {
      signals.push({ ...base, id: nextId("sig"), type: "ignored-memory", memoryId: cover.id, summary: `The draft took a different position than memory ${cover.id} in clause ${d.clause}.` });
    } else {
      signals.push({ ...base, id: nextId("sig"), type: "new-decision", summary: `${matter.lawyer} decided something memory does not cover, in clause ${d.clause}: ${describeAssertion(d.assertion)}.` });
    }
  }
  for (const u of unrequested) {
    signals.push({
      id: nextId("sig"),
      type: "unrequested",
      matterId: matter.id,
      clause: u.clause,
      feature: u.feature,
      memoryId: u.agentRefs[0],
      from: u.agentValue,
      to: u.originalValue,
      summary: `The draft changed ${featureLabel(u.feature).toLowerCase()} in clause ${u.clause} from ${formatValue(u.feature, u.originalValue)} to ${formatValue(u.feature, u.agentValue)}, and ${matter.lawyer} put it back.`,
    });
  }
  return signals;
}

function nextMemoryId(client: string, memory: MemoryItem[], offset = 0): string {
  const prefix = memory.find((m) => m.client === client)?.id.split("-")[0] ?? client.slice(0, 1).toUpperCase();
  const max = memory.filter((m) => m.client === client).reduce((n, m) => Math.max(n, Number(m.id.split("-")[1]) || 0), 0);
  return `${prefix}-${String(max + 1 + offset).padStart(2, "0")}`;
}

export function buildProposals(matter: Matter, signals: Signal[], results: DecisionResult[], memory: MemoryItem[]): MemoryProposal[] {
  const out: MemoryProposal[] = [];
  const mem = new Map(memory.map((m) => [m.id, m]));
  let offset = 0;
  for (const s of signals) {
    const r = results.find((x) => x.decision.id === s.decisionId);
    if (!r) {
      out.push({ id: `prop:${s.id}`, signalId: s.id, action: "none", question: "No memory change. Kept as a regression test so the agent stops making this change." });
      continue;
    }
    const d = r.decision;
    if (s.type === "ignored-memory") {
      out.push({ id: `prop:${s.id}`, signalId: s.id, action: "none", question: `Memory already says this. The draft failed to apply ${s.memoryId}, so this becomes a regression test rather than a memory change.` });
      continue;
    }
    const target = s.memoryId ? mem.get(s.memoryId) : undefined;
    const provenance = { how: (s.type === "instruction" ? "lawyer chat" : "lawyer edit") as "lawyer chat" | "lawyer edit", source: matter.title, clause: d.clause, by: matter.lawyer, date: matter.date };
    const text = d.note && d.note.length < 120 ? d.note.replace(/\.$/, "") : describeAssertion(d.assertion);
    const id = nextMemoryId(matter.client, memory, offset++);
    const proposed: MemoryItem = {
      id,
      client: matter.client,
      kind: target?.kind === "requirement" ? "requirement" : s.type === "instruction" ? "instruction" : "preference",
      text: describeAssertion(d.assertion),
      assertion: d.assertion,
      provenance,
      status: "active",
      docTypes: target?.docTypes,
      supersedes: target?.id,
    };
    const exception: MemoryItem = {
      id: `${id}x`,
      client: matter.client,
      kind: "exception",
      text: `${matter.counterparty} only: ${describeAssertion(d.assertion)}`,
      assertion: d.assertion,
      provenance,
      status: "active",
      matterId: matter.id,
    };
    const question =
      s.type === "override"
        ? `${matter.lawyer} changed ${featureLabel(d.assertion.kind === "feature" ? d.assertion.feature : "").toLowerCase() || "this term"} against ${target?.id} ("${target?.text}"). Is "${describeAssertion(d.assertion)}" the new standard for ${matter.client}, or only for ${matter.counterparty}? Reason given: ${text}.`
        : s.type === "instruction"
          ? `${matter.lawyer} asked to remember "${describeAssertion(d.assertion)}" for future matters.`
          : `${matter.lawyer} decided "${describeAssertion(d.assertion)}" with no memory behind it. Keep it for future ${matter.client} matters, or only for ${matter.counterparty}?`;
    out.push({ id: `prop:${s.id}`, signalId: s.id, action: s.type === "override" ? "update" : "add", question, proposed, exception, targetMemoryId: target?.id });
  }
  return out;
}

export function buildTests(matter: Matter, results: DecisionResult[], signals: Signal[]): RegressionTest[] {
  return results.map((r) => {
    const s = signals.find((x) => x.decisionId === r.decision.id);
    return {
      id: `test:${matter.id}:${r.decision.id}`,
      matterId: matter.id,
      clause: r.decision.clause,
      assertion: r.decision.assertion,
      description: `${matter.title}, clause ${r.decision.clause}: ${describeAssertion(r.decision.assertion)}`,
      fromSignal: s?.id,
    };
  });
}

/** Did the agent move this term away from the counterparty's paper? */
export function agentChanged(r: DecisionResult): boolean {
  return !valuesEqual(r.agentValue, r.originalValue);
}

/**
 * Precision counts only terms the agent actually changed: a "keep the
 * counterparty's term" decision that the agent satisfies by doing nothing adds
 * to recall but not to precision, so an idle draft cannot score well.
 */
export function matterMetrics(clauses: ClauseComparison[], results: DecisionResult[], unrequested: UnrequestedChange[]): MatterMetrics {
  const matched = results.filter((r) => r.outcome === "matched").length;
  const conflicts = results.filter((r) => r.outcome === "conflict").length;
  const missed = results.filter((r) => r.outcome === "missed").length;
  const changed = results.filter(agentChanged);
  const correctChanges = changed.filter((r) => r.outcome === "matched").length;
  const precisionDen = changed.length + unrequested.length;
  const precision = precisionDen ? correctChanges / precisionDen : 1;
  const recall = results.length ? matched / results.length : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    decisions: results.length,
    matched,
    conflicts,
    missed,
    unrequested: unrequested.length,
    agentChanges: changed.length,
    correctChanges,
    precision,
    recall,
    f1,
    redlineWords: clauses.reduce((n, c) => n + redlineSize(c.original, c.agent), 0),
    lawyerEditWords: clauses.reduce((n, c) => n + redlineSize(c.agent, c.lawyer), 0),
    clausesKept: clauses.filter((c) => c.outcome === "kept").length,
    clausesModified: clauses.filter((c) => c.outcome === "modified").length,
    clausesReverted: clauses.filter((c) => c.outcome === "reverted").length,
    clausesMissed: clauses.filter((c) => c.outcome === "missed").length,
  };
}

/** Full comparison of one agent draft with the lawyer's final. */
export function compareMatter(matter: Matter, draft: Pick<AgentDraft, "clauses" | "edits">, memory: MemoryItem[], decisions: Decision[] = matter.decisions): MatterComparison {
  seq = 0;
  const refs: Record<string, string[]> = {};
  for (const e of draft.edits) refs[e.clause] = [...new Set([...(refs[e.clause] ?? []), ...e.memoryRefs])];
  const applicable = effectiveMemory(applicableMemory(memory, matter.client, matter.documentType, matter.id));
  const clauses = compareClauses(matter.original, draft.clauses, matter.lawyerFinal, refs);
  const results = evaluateDecisions(matter, draft.clauses, decisions, refs, applicable);
  const unrequested = unrequestedChanges(matter.original, draft.clauses, matter.lawyerFinal, decisions, refs);
  const signals = buildSignals(matter, results, unrequested, applicable);
  const proposals = buildProposals(matter, signals, results, memory);
  const tests = buildTests(matter, results, signals);
  return { matterId: matter.id, clauses, decisions: results, unrequested, signals, proposals, tests, metrics: matterMetrics(clauses, results, unrequested) };
}

/** Run a regression test against a draft. */
export function runTest(t: RegressionTest, draft: Clause[]): boolean {
  return evaluateAssertion(draft, t.assertion, t.clause).pass;
}

export function summarizeMetrics(all: MatterMetrics[]) {
  const sum = (k: keyof MatterMetrics) => all.reduce((n, m) => n + (m[k] as number), 0);
  const matched = sum("matched");
  const unrequested = sum("unrequested");
  const decisions = sum("decisions");
  const changes = sum("agentChanges") + unrequested;
  const precision = changes ? sum("correctChanges") / changes : 1;
  const recall = decisions ? matched / decisions : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    matters: all.length,
    decisions,
    matched,
    conflicts: sum("conflicts"),
    missed: sum("missed"),
    unrequested,
    precision,
    recall,
    f1,
    lawyerEditWords: all.length ? sum("lawyerEditWords") / all.length : 0,
    redlineWords: all.length ? sum("redlineWords") / all.length : 0,
  };
}
