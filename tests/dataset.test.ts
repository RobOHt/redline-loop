import { describe, expect, it } from "vitest";
import { CLIENTS, MATTERS } from "../src/data/dataset";
import { evaluateAssertion, extractFromDocument, satisfies } from "../src/core/features";
import { deriveDecisions } from "../src/core/compare";
import { pairClauses, writeDocx } from "../src/core/docx/write";
import { clauseViews, parseDocx } from "../src/core/docx/read";
import { applicableMemory, memoryFindings } from "../src/core/audit";

describe("dataset integrity", () => {
  it("has three clients with four matters each, in date order", () => {
    expect(CLIENTS.map((c) => c.id)).toEqual(["northstar", "halden", "quarry"]);
    for (const c of CLIENTS) {
      const ms = MATTERS.filter((m) => m.client === c.id);
      expect(ms).toHaveLength(4);
      expect([...ms].sort((a, b) => a.date.localeCompare(b.date)).map((m) => m.id)).toEqual(ms.map((m) => m.id));
    }
  });

  for (const m of MATTERS) {
    describe(m.id, () => {
      it("keeps the same clauses in the original and the final", () => {
        expect(m.lawyerFinal.map((c) => c.id)).toEqual(m.original.map((c) => c.id));
        expect(new Set(m.original.map((c) => c.id)).size).toBe(m.original.length);
      });

      it("has a final that satisfies every decision", () => {
        for (const d of m.decisions) {
          expect(evaluateAssertion(m.lawyerFinal, d.assertion, d.clause).pass, d.id).toBe(true);
          expect(m.original.some((c) => c.id === d.clause), d.id).toBe(true);
        }
      });

      it("labels every term the lawyer changed", () => {
        const derived = deriveDecisions(m.original, m.lawyerFinal).filter((d) => d.assertion.kind === "feature");
        const gold = new Set(m.decisions.filter((d) => d.assertion.kind === "feature").map((d) => (d.assertion as { feature: string }).feature));
        for (const d of derived) expect(gold.has((d.assertion as { feature: string }).feature), `${m.id} unlabeled change ${d.id}`).toBe(true);
      });

      it("only keeps the counterparty's term in a decision when the decision is deal only", () => {
        for (const d of m.decisions) {
          if (d.assertion.kind !== "feature") {
            expect(evaluateAssertion(m.original, d.assertion, d.clause).pass, d.id).toBe(false);
            continue;
          }
          const before = extractFromDocument(m.original, d.assertion.feature, d.clause).value;
          if (satisfies(d.assertion.op, d.assertion.value, before)) expect(d.scope, `${d.id} keeps the original`).toBe("deal");
        }
      });

      it("round trips through a tracked changes .docx", async () => {
        const bytes = await writeDocx({ title: m.title, author: m.lawyer, date: "2026-12-16T00:00:00Z", clauses: pairClauses(m.original, m.lawyerFinal) });
        const v = clauseViews(await parseDocx(bytes), () => false);
        expect(v.original).toEqual(m.original);
        expect(v.final).toEqual(m.lawyerFinal);
      });
    });
  }

  it("gives the agent real work: seed memory fails on the counterparty's paper", () => {
    let failing = 0;
    for (const m of MATTERS) {
      const client = CLIENTS.find((c) => c.id === m.client)!;
      failing += memoryFindings(m.original, applicableMemory(client.seedMemory, m.client, m.documentType, m.id)).length;
    }
    expect(failing).toBeGreaterThan(20);
  });
});
