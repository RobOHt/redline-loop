// Client memory over time, under three policies for learning from lawyer finals.
//
//   frozen   memory never changes after the seed; the agent repeats its mistakes.
//   naive    every lawyer decision becomes a standing item; one deal's exception
//            becomes the client's default.
//   scoped   each decision is applied the way the lawyer answers the proposal:
//            "new standard" updates memory, "this deal only" is stored as an
//            exception tied to that matter.
//
// The experiment runs the agent on each client's matters in order and measures
// how each policy affects the next matter.

import type { Assertion, Client, Decision, Matter, MemoryItem } from "./types";
import { assertionKey, describeAssertion, satisfies } from "./features";

export type MemoryPolicy = "frozen" | "naive" | "scoped";

function nextId(client: string, memory: MemoryItem[]): string {
  const prefix = memory.find((m) => m.client === client)?.id.split("-")[0] ?? client.slice(0, 1).toUpperCase();
  const max = memory.filter((m) => m.client === client).reduce((n, m) => Math.max(n, Number.parseInt(m.id.split("-")[1] ?? "0", 10) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(2, "0")}`;
}

/** Write a standing item for an assertion, superseding any active item on the same term. */
export function upsertStanding(memory: MemoryItem[], matter: Matter, d: Pick<Decision, "assertion" | "note" | "explicit" | "clause">): MemoryItem[] {
  const key = assertionKey(d.assertion);
  const old = memory.find((m) => m.client === matter.client && m.status === "active" && m.kind !== "exception" && assertionKey(m.assertion) === key);
  // A decision that memory already allows (45 days against "at least 45 days") teaches nothing new.
  if (old && consistent(old.assertion, d.assertion)) return memory;
  const id = nextId(matter.client, memory);
  const item: MemoryItem = {
    id,
    client: matter.client,
    kind: old?.kind ?? (d.explicit ? "instruction" : "preference"),
    text: describeAssertion(d.assertion),
    assertion: d.assertion,
    provenance: { how: d.explicit ? "lawyer chat" : "lawyer edit", source: matter.title, clause: d.clause, by: matter.lawyer, date: matter.date },
    status: "active",
    docTypes: old?.docTypes,
    supersedes: old?.id,
  };
  return [...memory.map((m) => (m === old ? { ...m, status: "superseded" as const, supersededBy: id } : m)), item];
}

/** Store a deal-only exception; it applies to its own matter and never to later ones. */
export function addException(memory: MemoryItem[], matter: Matter, d: Pick<Decision, "assertion" | "clause">): MemoryItem[] {
  const id = `${nextId(matter.client, memory)}`;
  return [
    ...memory,
    {
      id,
      client: matter.client,
      kind: "exception",
      text: `${matter.counterparty} only: ${describeAssertion(d.assertion)}`,
      assertion: d.assertion,
      provenance: { how: "lawyer edit", source: matter.title, clause: d.clause, by: matter.lawyer, date: matter.date },
      status: "active",
      matterId: matter.id,
    },
  ];
}

export function sameAssertion(a: Assertion, b: Assertion): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Does the decision fall within what the memory item already allows? */
export function consistent(memory: Assertion, decision: Assertion): boolean {
  if (memory.kind === "feature" && decision.kind === "feature") {
    return memory.feature === decision.feature && satisfies(memory.op, memory.value, decision.value);
  }
  if (memory.kind === "phrase" && decision.kind === "phrase") return memory.expect === decision.expect;
  return sameAssertion(memory, decision);
}

/** How the lawyer answered "new standard or this deal only?" for a decision. */
export type ScopeOf = (d: Decision) => "standing" | "deal";

/** Memory after learning from one matter's lawyer final under a policy. */
export function learnFromMatter(
  memory: MemoryItem[],
  matter: Matter,
  policy: MemoryPolicy,
  decisions: Decision[] = matter.decisions,
  scopeOf: ScopeOf = (d) => d.scope,
): MemoryItem[] {
  if (policy === "frozen") return memory;
  let m = memory;
  for (const d of decisions) {
    if (policy === "naive" || scopeOf(d) === "standing") m = upsertStanding(m, matter, d);
    else m = addException(m, matter, d);
  }
  return m;
}

/**
 * Memory each matter would see if the client's earlier matters had been learned
 * under the policy. Returns a map from matter id to the memory before that matter.
 */
export function memoryTimeline(client: Client, matters: Matter[], policy: MemoryPolicy, scopeOf?: ScopeOf): Map<string, MemoryItem[]> {
  const ordered = matters.filter((x) => x.client === client.id).sort((a, b) => a.date.localeCompare(b.date));
  const out = new Map<string, MemoryItem[]>();
  let memory = client.seedMemory;
  for (const matter of ordered) {
    out.set(matter.id, memory);
    memory = learnFromMatter(memory, matter, policy, matter.decisions, scopeOf);
  }
  out.set(`${client.id}:after`, memory);
  return out;
}
