import { describe, expect, it } from "vitest";
import { CLIENTS, MATTERS } from "../src/data/dataset";
import { compareMatter, deriveDecisions, runTest, summarizeMetrics } from "../src/core/compare";
import { learnFromMatter, memoryTimeline } from "../src/core/memory";
import { markupAudit, applicableMemory } from "../src/core/audit";
import type { AgentEdit, Clause, Matter } from "../src/core/types";

const matter = (id: string) => MATTERS.find((m) => m.id === id)!;
const client = (id: string) => CLIENTS.find((c) => c.id === id)!;

function draftOf(m: Matter, changes: Record<string, { text: string; refs?: string[] }>) {
  const clauses: Clause[] = m.original.map((c) => (changes[c.id] ? { ...c, text: changes[c.id].text } : c));
  const edits: AgentEdit[] = Object.entries(changes).map(([clause, v]) => ({ clause, newText: v.text, reason: "", memoryRefs: v.refs ?? [] }));
  return { clauses, edits };
}

describe("the Kestrel MSA from the launch film", () => {
  const m = matter("northstar-3-kestrel");
  // The agent applies Northstar's memory as it stood before the matter: 12 month cap,
  // opt-in renewal, 45 day payment, restricted data use, mutual indemnity and NY law.
  const draft = draftOf(m, {
    "2": { text: "Customer shall pay all fees within forty-five (45) days of the invoice date.", refs: ["N-03"] },
    "3": { text: "Kestrel shall use Customer Data solely to provide the Services to Customer.", refs: ["N-04"] },
    "6": { text: "Each party shall defend, indemnify and hold harmless the other party from any third party claim arising from its breach of this Agreement." },
    "8.1": { text: "Each party's aggregate liability under this Agreement shall not exceed the fees paid in the preceding twelve (12) months.", refs: ["N-01"] },
    "10.2": { text: "This Agreement may be renewed only by mutual written agreement of the parties.", refs: ["N-02"] },
    "11": { text: "This Agreement is governed by the laws of the State of New York." },
  });
  const memory = client("northstar").seedMemory;
  const cmp = compareMatter(m, draft, memory);

  it("scores the draft decision by decision", () => {
    const byId = Object.fromEntries(cmp.decisions.map((r) => [r.decision.id, r.outcome]));
    expect(byId).toEqual({
      "n3-cap": "conflict",
      "n3-renewal": "matched",
      "n3-window": "missed",
      "n3-payment": "matched",
      "n3-data": "matched",
      "n3-indemnity": "matched",
      "n3-law": "matched",
    });
    expect(cmp.metrics.matched).toBe(5);
    expect(cmp.metrics.recall).toBeCloseTo(5 / 7);
  });

  it("attributes the lawyer's 6 month cap to the memory item behind the agent's 12", () => {
    const s = cmp.signals.find((x) => x.decisionId === "n3-cap")!;
    expect(s.type).toBe("override");
    expect(s.memoryId).toBe("N-01");
    expect(s.from).toBe(12);
    expect(s.to).toBe(6);
    const p = cmp.proposals.find((x) => x.signalId === s.id)!;
    expect(p.action).toBe("update");
    expect(p.targetMemoryId).toBe("N-01");
    expect(p.proposed?.supersedes).toBe("N-01");
    expect(p.proposed?.provenance).toMatchObject({ how: "lawyer edit", by: "Jamie Lee", clause: "8.1" });
    expect(p.exception?.kind).toBe("exception");
    expect(p.question).toMatch(/new standard/);
  });

  it("turns the lawyer's \"remember this\" into an instruction", () => {
    const s = cmp.signals.find((x) => x.decisionId === "n3-window")!;
    expect(s.type).toBe("instruction");
    expect(cmp.proposals.find((x) => x.signalId === s.id)?.action).toBe("add");
  });

  it("writes one regression test per decision, and the draft fails the ones it missed", () => {
    expect(cmp.tests).toHaveLength(7);
    const failing = cmp.tests.filter((t) => !runTest(t, draft.clauses)).map((t) => t.clause).sort();
    expect(failing).toEqual(["10.2", "8.1"]);
    for (const t of cmp.tests) expect(runTest(t, m.lawyerFinal)).toBe(true);
  });

  it("measures how much the lawyer still had to change", () => {
    expect(cmp.metrics.lawyerEditWords).toBeGreaterThan(0);
    const perfect = compareMatter(m, draftOf(m, Object.fromEntries(m.lawyerFinal.map((c) => [c.id, { text: c.text }]))), memory);
    expect(perfect.metrics.lawyerEditWords).toBe(0);
    expect(perfect.metrics.f1).toBe(1);
  });
});

describe("deal only exceptions and unrequested changes", () => {
  const m = matter("northstar-2-harbor");
  it("flags the 45 day payment the lawyer put back to 30 as an override of N-03 for this deal", () => {
    const draft = draftOf(m, { "2": { text: "Customer shall pay the subscription fees in the order form. Invoices are due forty-five (45) days from the invoice date.", refs: ["N-03"] } });
    const cmp = compareMatter(m, draft, client("northstar").seedMemory);
    const r = cmp.decisions.find((x) => x.decision.id === "n2-payment")!;
    expect(r.outcome).toBe("conflict");
    const s = cmp.signals.find((x) => x.decisionId === "n2-payment")!;
    expect(s.type).toBe("override");
    expect(s.memoryId).toBe("N-03");
  });

  it("counts a change the lawyer undid on a term with no decision as unrequested", () => {
    const draft = draftOf(m, { "5": { text: "Each party shall keep the other party's confidential information confidential for five (5) years and use it only to perform this Agreement." } });
    const cmp = compareMatter(m, draft, client("northstar").seedMemory);
    expect(cmp.unrequested.map((u) => u.feature)).toEqual(["confidentiality_years"]);
    expect(cmp.signals.some((s) => s.type === "unrequested")).toBe(true);
    expect(cmp.metrics.precision).toBe(0);
  });
});

describe("memory policies", () => {
  const northstar = client("northstar");
  const ms = MATTERS.filter((m) => m.client === "northstar");

  it("frozen memory never changes", () => {
    const t = memoryTimeline(northstar, MATTERS, "frozen");
    expect(t.get("northstar-4-orbit")).toEqual(northstar.seedMemory);
  });

  it("scoped memory learns standing decisions and keeps exceptions to their deal", () => {
    const t = memoryTimeline(northstar, MATTERS, "scoped");
    const before4 = applicableMemory(t.get("northstar-4-orbit")!, "northstar", "MSA", "northstar-4-orbit");
    const capItem = before4.find((x) => x.assertion.kind === "feature" && x.assertion.feature === "liability_cap_months")!;
    expect(capItem.assertion).toMatchObject({ value: 6 });
    expect(capItem.provenance.source).toBe("Kestrel Systems MSA");
    expect(before4.find((x) => x.assertion.kind === "feature" && x.assertion.feature === "payment_days")!.assertion).toMatchObject({ op: "gte", value: 45 });
    expect(before4.some((x) => x.assertion.kind === "feature" && x.assertion.feature === "data_breach_cap_months")).toBe(false);
    expect(before4.some((x) => x.assertion.kind === "feature" && x.assertion.feature === "renewal_discussion_days")).toBe(true);
    const superseded = t.get("northstar-4-orbit")!.find((x) => x.id === "N-01")!;
    expect(superseded.status).toBe("superseded");
  });

  it("naive memory turns Harbor's exceptions into Northstar's defaults", () => {
    const t = memoryTimeline(northstar, MATTERS, "naive");
    const before3 = applicableMemory(t.get("northstar-3-kestrel")!, "northstar", "MSA", "northstar-3-kestrel");
    expect(before3.find((x) => x.assertion.kind === "feature" && x.assertion.feature === "payment_days")!.assertion).toMatchObject({ value: 30 });
    expect(before3.some((x) => x.assertion.kind === "feature" && x.assertion.feature === "data_breach_cap_months")).toBe(true);
  });

  it("the markup audit catches what the film's audit caught", () => {
    const m = ms[2];
    const draft = m.original.map((c) => (c.id === "10.2" ? { ...c, text: "This Agreement renews automatically for successive one (1) year terms unless either party gives thirty (30) days' notice before the end of the then-current term." } : c));
    const findings = markupAudit(m.original, draft, applicableMemory(northstar.seedMemory, "northstar", "MSA", m.id));
    const renewal = findings.find((f) => f.memoryId === "N-02")!;
    expect(renewal.message).toMatch(/renews automatically/);
    expect(renewal.clause).toBe("10.2");
  });

  it("learning from one matter is idempotent for decisions memory already holds", () => {
    const m = ms[0];
    const once = learnFromMatter(northstar.seedMemory, m, "scoped");
    const twice = learnFromMatter(once, m, "scoped");
    expect(twice).toEqual(once);
  });
});

describe("drafting checks", () => {
  const m = matter("northstar-1-vela");
  it("flags mismatched numbers, missing sections, undefined terms and emptied clauses", () => {
    const draft = m.original.map((c) => {
      if (c.id === "2") return { ...c, text: "Customer shall pay each invoice within thirty (60) days after the invoice date, subject to Section 14." };
      if (c.id === "8.1") return { ...c, text: "Each party's aggregate liability shall not exceed twelve (12) months of fees, except for a Data Incident." };
      if (c.id === "10") return { ...c, text: "" };
      return c;
    });
    const kinds = markupAudit(m.original, draft, []).map((f) => f.id.split(":")[0]).sort();
    expect(kinds).toEqual(["empty", "number", "term", "xref"]);
  });
});

describe("decisions derived from an uploaded final", () => {
  it("recovers typed decisions and falls back to wording", () => {
    const m = matter("quarry-3-summit");
    const derived = deriveDecisions(m.original, m.lawyerFinal);
    const features = derived.filter((d) => d.assertion.kind === "feature").map((d) => (d.assertion as { feature: string }).feature).sort();
    expect(features).toEqual(["consequential_excluded", "liability_cap_months", "payment_days", "termination_convenience_days", "warranty_months"]);
    const wording = derived.find((d) => d.assertion.kind === "phrase")!;
    expect(wording.clause).toBe("6");
  });

  it("summarizes metrics across matters", () => {
    const s = summarizeMetrics([
      { decisions: 4, matched: 3, conflicts: 1, missed: 0, unrequested: 0, agentChanges: 4, correctChanges: 3, precision: 0.75, recall: 0.75, f1: 0.75, redlineWords: 10, lawyerEditWords: 4, clausesKept: 3, clausesModified: 1, clausesReverted: 0, clausesMissed: 0 },
      { decisions: 2, matched: 1, conflicts: 0, missed: 1, unrequested: 1, agentChanges: 1, correctChanges: 1, precision: 0.5, recall: 0.5, f1: 0.5, redlineWords: 6, lawyerEditWords: 8, clausesKept: 1, clausesModified: 0, clausesReverted: 1, clausesMissed: 1 },
    ]);
    expect(s.recall).toBeCloseTo(4 / 6);
    expect(s.precision).toBeCloseTo(4 / 6);
    expect(s.lawyerEditWords).toBe(6);
  });
});
