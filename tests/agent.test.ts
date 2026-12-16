import { describe, expect, it } from "vitest";
import { CLIENTS, MATTERS } from "../src/data/dataset";
import { applyEdits, runAgent, variantById } from "../src/agent/agent";
import { mockCaller } from "../src/agent/providers";
import { modelByKey } from "../src/agent/models";
import { memoryBlock, systemPrompt, userPrompt } from "../src/agent/prompt";
import { applicableMemory } from "../src/core/audit";
import { compareMatter } from "../src/core/compare";

const m = MATTERS.find((x) => x.id === "northstar-3-kestrel")!;
const client = CLIENTS.find((c) => c.id === "northstar")!;
const memory = applicableMemory(client.seedMemory, "northstar", "MSA", m.id);
const input = { matterId: m.id, client, documentType: m.documentType, counterparty: m.counterparty, title: m.title, request: m.request, clauses: m.original, memory };
const mock = modelByKey("mock");

describe("applyEdits", () => {
  it("applies find and replace spans, appends with an empty find, and rejects what does not fit", () => {
    const ids = new Set(["N-01", "N-02"]);
    const r = applyEdits(
      m.original,
      [
        { clause: "8.1", find: "shall be unlimited", replace: "shall not exceed the fees paid in the preceding twelve (12) months", reason: "cap", memory_refs: ["N-01", "X-99"] },
        { clause: "Section 10.2.", find: "renews automatically for successive one (1) year terms unless either party gives ninety (90) days' notice before the end of the then-current term", replace: "may be renewed only by the written agreement of both parties", reason: "opt in", memory_refs: ["N-02"] },
        { clause: "2", find: "", replace: "Overdue amounts bear interest at one percent (1%) per month.", reason: "interest", memory_refs: [] },
        { clause: "4", find: "text that is not there", replace: "x", reason: "", memory_refs: [] },
        { clause: "99", find: "a", replace: "b", reason: "", memory_refs: [] },
      ],
      "spans",
      ids,
    );
    const text = (id: string) => r.clauses.find((c) => c.id === id)!.text;
    expect(text("8.1")).toBe("Each party's aggregate liability under this Agreement shall not exceed the fees paid in the preceding twelve (12) months.");
    expect(text("10.2")).toBe("This Agreement may be renewed only by the written agreement of both parties.");
    expect(text("2")).toMatch(/one percent \(1%\) per month\.$/);
    expect(r.edits.map((e) => e.clause).sort()).toEqual(["10.2", "2", "8.1"]);
    expect(r.edits.find((e) => e.clause === "8.1")!.memoryRefs).toEqual(["N-01"]);
    expect(r.rejected.map((x) => x.clause)).toEqual(["4", "99"]);
  });

  it("rewrites whole clauses in rewrite mode", () => {
    const r = applyEdits(m.original, [{ clause: "11", new_text: "This Agreement is governed by the laws of the State of New York.", reason: "", memory_refs: [] }], "rewrite", new Set());
    expect(r.clauses.find((c) => c.id === "11")!.text).toBe("This Agreement is governed by the laws of the State of New York.");
  });
});

describe("prompts", () => {
  it("shows structured memory with ids and provenance, notes without", () => {
    expect(memoryBlock(memory, "structured")).toContain("N-01 [preference]: Cap each party's aggregate liability at 12 months of fees");
    expect(memoryBlock(memory, "structured")).toContain("approved position · Northstar MSA 2023 · clause 8.1 · by J. Lee");
    expect(memoryBlock(memory, "notes")).not.toContain("N-01");
    expect(memoryBlock(memory, "none")).toBe("");
    expect(userPrompt(input, "structured")).toContain("[10.2] Renewal. This Agreement renews automatically");
    expect(systemPrompt("spans", "structured")).toMatch(/memory_refs/);
  });
});

describe("runAgent", () => {
  it("runs the audit fix pass when the first draft misses a client requirement", async () => {
    const first = {
      edits: [
        { clause: "8.1", find: "shall be unlimited", replace: "shall not exceed the fees paid in the preceding twelve (12) months", reason: "N-01", memory_refs: ["N-01"] },
        { clause: "10.2", find: "ninety (90)", replace: "thirty (30)", reason: "shorter notice", memory_refs: [] },
      ],
      summary: "Capped liability and shortened notice.",
      questions: [],
    };
    const second = {
      edits: [
        first.edits[0],
        { clause: "10.2", find: "renews automatically for successive one (1) year terms unless either party gives ninety (90) days' notice before the end of the then-current term", replace: "may be renewed only by the written agreement of both parties", reason: "N-02", memory_refs: ["N-02"] },
      ],
      summary: "Capped liability; renewal is opt in.",
      questions: [],
    };
    const seen: string[] = [];
    const caller = mockCaller((req, call) => {
      seen.push(req.messages[req.messages.length - 1].content);
      return call === 0 ? first : second;
    });
    const draft = await runAgent(input, variantById("structured-audit"), mock, caller);
    expect(draft.usage.calls).toBe(2);
    expect(seen[1]).toMatch(/markup audit/i);
    expect(seen[1]).toMatch(/renews automatically/);
    expect(draft.auditBeforeFix?.some((f) => f.memoryId === "N-02")).toBe(true);
    const cmp = compareMatter(m, draft, client.seedMemory);
    expect(cmp.decisions.find((d) => d.decision.id === "n3-renewal")!.outcome).toBe("matched");
  });

  it("skips the fix pass when the audit is clean, and retries once on a malformed reply", async () => {
    let calls = 0;
    const caller = async () => {
      calls++;
      const text = calls === 1 ? "not json" : JSON.stringify({ edits: [], summary: "No changes.", questions: [] });
      return { text, inputTokens: 10, outputTokens: 5, costUsd: 0, latencyMs: 1, stopReason: "end_turn", servedBy: "mock" };
    };
    const draft = await runAgent({ ...input, memory: [] }, variantById("no-memory"), mock, caller);
    expect(calls).toBe(2);
    expect(draft.edits).toEqual([]);
    expect(draft.clauses).toEqual(m.original);
  });
});
