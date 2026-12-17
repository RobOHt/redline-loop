import { describe, expect, it } from "vitest";
import { CLIENTS, MATTERS } from "../src/data/dataset";
import { runRulesAgent } from "../src/agent/rules";
import { memoryTimeline, type MemoryPolicy } from "../src/core/memory";
import { applicableMemory, markupAudit } from "../src/core/audit";
import { compareMatter, summarizeMetrics } from "../src/core/compare";

function run(policy: MemoryPolicy) {
  const out = [];
  for (const client of CLIENTS) {
    const timeline = memoryTimeline(client, MATTERS, policy);
    for (const m of MATTERS.filter((x) => x.client === client.id)) {
      const memory = timeline.get(m.id)!;
      const draft = runRulesAgent(m.id, m.original, applicableMemory(memory, m.client, m.documentType, m.id));
      out.push({ m, draft, cmp: compareMatter(m, draft, memory) });
    }
  }
  return out;
}

describe("rules baseline", () => {
  const frozen = run("frozen");
  const naive = run("naive");
  const scoped = run("scoped");
  const f1 = (r: ReturnType<typeof run>) => summarizeMetrics(r.map((x) => x.cmp.metrics)).f1;

  it("orders the memory policies scoped > naive > frozen", () => {
    expect(f1(scoped)).toBeGreaterThan(f1(naive));
    expect(f1(naive)).toBeGreaterThan(f1(frozen));
  });

  it("satisfies every memory item it applies, so the audit finds no memory errors", () => {
    for (const { m, draft } of scoped) {
      const client = CLIENTS.find((c) => c.id === m.client)!;
      const memory = applicableMemory(memoryTimeline(client, MATTERS, "scoped").get(m.id)!, m.client, m.documentType, m.id);
      const memoryErrors = markupAudit(m.original, draft.clauses, memory).filter((f) => f.kind === "memory");
      expect(memoryErrors, m.id).toEqual([]);
      expect(draft.rejectedEdits, m.id).toEqual([]);
    }
  });

  it("cannot read the client's request: it pushes Northstar's 45 days on Harbor, who would not move off net 30", () => {
    const harbor = scoped.find((x) => x.m.id === "northstar-2-harbor")!;
    expect(harbor.cmp.decisions.find((d) => d.decision.id === "n2-payment")!.outcome).toBe("conflict");
  });

  it("with frozen memory repeats the 12 month cap after the lawyer moved Northstar to 6", () => {
    const orbit = frozen.find((x) => x.m.id === "northstar-4-orbit")!;
    expect(orbit.cmp.decisions.find((d) => d.decision.id === "n4-cap")!.agentValue).toBe(12);
    const orbitScoped = scoped.find((x) => x.m.id === "northstar-4-orbit")!;
    expect(orbitScoped.cmp.decisions.find((d) => d.decision.id === "n4-cap")!.outcome).toBe("matched");
  });

  it("with naive memory carries Harbor's data breach cap into later Northstar deals", () => {
    const kestrel = naive.find((x) => x.m.id === "northstar-3-kestrel")!;
    expect(kestrel.cmp.unrequested.map((u) => u.feature)).toContain("data_breach_cap_months");
  });
});
