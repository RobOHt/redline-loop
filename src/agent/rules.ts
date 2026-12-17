// A rules-only baseline: applies client memory with clause templates, no model.
//
// It is what a playbook engine without a language model can do: rewrite the
// terms memory covers, in the document's own number style, and nothing else. It
// cannot read the client's request ("they can't move off net 30"), cannot handle
// wording its patterns do not recognize, and has nothing to say where memory is
// silent, which is exactly what the comparison with the LLM agent is meant to show.

import type { AgentDraft, AgentEdit, Assertion, Clause, MemoryItem } from "../core/types";
import { FEATURE_BY_KEY, describeAssertion, evaluateAssertion, satisfies } from "../core/features";
import { QUANTITY, sentences, spelled } from "../core/text";
import { effectiveMemory } from "../core/audit";

type Writer = (clause: Clause, value: number | boolean | string, doc: Clause[]) => string | null;

const spell = (n: number) => spelled(n);

/** Replace the first quantity in the sentence matching `where` with a new number. */
function replaceQuantity(text: string, where: RegExp, unit: string, n: number): string | null {
  const parts = sentences(text);
  for (let i = 0; i < parts.length; i++) {
    if (!where.test(parts[i])) continue;
    const re = new RegExp(`${QUANTITY}(\\s*-?\\s*)(${unit})`, "i");
    if (!re.test(parts[i])) continue;
    parts[i] = parts[i].replace(re, (...m) => `${spell(n)}${m[4]}${m[5]}`);
    return parts.join(" ");
  }
  return null;
}

function replaceSentence(text: string, where: RegExp, replacement: string): string | null {
  const parts = sentences(text);
  const i = parts.findIndex((s) => where.test(s));
  if (i === -1) return null;
  parts[i] = replacement;
  return parts.join(" ");
}

function subjectOf(text: string, verb: RegExp): string {
  const m = text.match(new RegExp(`([A-Z][A-Za-z]+)\\s+${verb.source}`));
  return m ? m[1] : "Provider";
}

const WRITERS: Record<string, Writer> = {
  liability_cap_months: (c, v) => {
    if (typeof v !== "number") return null;
    const capped = replaceQuantity(c.text, /exceed|limited\s+to/i, "months?", v);
    if (capped) return capped;
    return c.text.replace(
      /^(?:[^.]*?)(?:aggregate\s+)?liability[^.]*?(?:shall|will)\s+(?:be\s+unlimited|not\s+be\s+limited)[^.]*\./i,
      `Each party's aggregate liability under this Agreement shall not exceed the fees paid or payable in the preceding ${spell(v)} months.`,
    );
  },
  data_breach_cap_months: (c, v) => {
    if (typeof v !== "number") return null;
    return c.text.replace(/\.\s*$/, `, except that for claims arising from any unauthorized access to or disclosure of Customer Data, each party's aggregate liability shall not exceed the fees paid or payable in the preceding ${spell(v)} months.`);
  },
  auto_renewal: (c, v) => (v === false ? replaceSentence(c.text, /renew/i, "This Agreement may be renewed only by the written agreement of both parties.") : null),
  renewal_discussion_days: (c, v) =>
    typeof v === "number" ? `${c.text} The parties will meet to discuss any renewal during the ${spell(v)} days before the end of the then-current term.` : null,
  payment_days: (c, v) => (typeof v === "number" ? replaceQuantity(c.text, /within|due|payable/i, "days?", v) : null),
  late_interest_pct: (c, v) => {
    if (typeof v !== "number") return null;
    if (/%|percent/i.test(c.text)) return c.text.replace(/(?:one\s+and\s+one-half|one|two)?\s*(?:percent\s*)?\(?\d+(?:\.\d+)?\s*%\)?|\d+(?:\.\d+)?\s+percent/i, ` ${v}%`).replace(/\s{2,}/g, " ");
    return `${c.text} Overdue amounts bear interest at ${v}% per month.`;
  },
  termination_convenience_days: (c, v) => (typeof v === "number" ? replaceQuantity(c.text, /convenience|without\s+cause/i, "days?", v) : null),
  governing_law: (c, v) => {
    if (typeof v !== "string") return null;
    const target = v === "Ontario" ? "the Province of Ontario and the federal laws of Canada applicable therein" : `the State of ${v}`;
    return c.text.replace(/the\s+(?:State|Province|Commonwealth)\s+of\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?(?:\s+and\s+the\s+federal\s+laws\s+of\s+Canada\s+applicable\s+therein)?/, target);
  },
  indemnity_mutual: (c, v) =>
    v === true
      ? replaceSentence(c.text, /indemnif/i, "Each party shall defend, indemnify and hold harmless the other party from any third party claim arising from its breach of this Agreement or its gross negligence or wilful misconduct.")
      : null,
  confidentiality_years: (c, v) => (typeof v === "number" ? replaceQuantity(c.text, /continue|survive|period|for/i, "years?", v) : null),
  trade_secrets_indefinite: (c, v) =>
    v === true ? `${c.text} With respect to trade secrets, these obligations continue for as long as the information remains a trade secret under applicable law.` : null,
  residuals: (_c, v) => (v === false ? "[Reserved]" : null),
  warranty_months: (c, v) => (typeof v === "number" ? replaceQuantity(c.text, /warrant/i, "months?", v) : null),
  consequential_excluded: (c, v) => {
    if (v !== true) return null;
    const sentence = "Neither party shall be liable for any indirect, special, incidental or consequential damages, including lost profits, arising from this Agreement.";
    return replaceSentence(c.text, /indirect|consequential|lost\s+(?:profits|sales)|losses|damages/i, sentence) ?? `${c.text} ${sentence}`;
  },
  data_use_restricted: (c, v) => {
    if (v !== true) return null;
    const who = subjectOf(c.text, /may\s+(?:collect\s+and\s+)?use/);
    return replaceSentence(c.text, /may\s+(?:collect\s+and\s+)?use/i, `${who} shall use Customer Data solely to provide the Services to Customer and for no other purpose.`);
  },
};

/** Target value a memory assertion asks for. */
function target(a: Assertion & { kind: "feature" }): number | boolean | string {
  return a.value;
}

function pickClause(doc: Clause[], a: Assertion): Clause | undefined {
  if (a.kind === "phrase") {
    const hint = a.clauseHint ? new RegExp(a.clauseHint, "i") : null;
    return (hint && doc.find((c) => hint.test(c.heading))) || doc[doc.length - 1];
  }
  const f = FEATURE_BY_KEY[a.feature];
  if (!f) return undefined;
  if (a.feature === "consequential_excluded") {
    return doc.find((c) => /damages/i.test(c.heading)) ?? doc.find((c) => f.appliesTo(c));
  }
  if (a.feature === "data_breach_cap_months") return doc.find((c) => /liabil/i.test(c.heading));
  if (a.feature === "trade_secrets_indefinite") {
    return doc.find((c) => FEATURE_BY_KEY.confidentiality_years.extract(c.text) !== null) ?? doc.find((c) => f.appliesTo(c));
  }
  return doc.find((c) => f.appliesTo(c) && f.extract(c.text) !== null) ?? doc.find((c) => f.appliesTo(c));
}

/** Apply the general cap before any special cap that hangs off it. */
const ORDER: Record<string, number> = { data_breach_cap_months: 1 };
const orderOf = (m: MemoryItem) => (m.assertion.kind === "feature" ? ORDER[m.assertion.feature] ?? 0 : 0);

export function runRulesAgent(matterId: string, original: Clause[], memory: MemoryItem[]): AgentDraft {
  const doc = original.map((c) => ({ ...c }));
  const edits = new Map<string, AgentEdit>();
  const rejected: { clause: string; problem: string }[] = [];
  for (const m of [...effectiveMemory(memory)].sort((x, y) => orderOf(x) - orderOf(y))) {
    const a = m.assertion;
    if (evaluateAssertion(doc, a).pass) continue;
    const clause = pickClause(doc, a);
    if (!clause) {
      rejected.push({ clause: "?", problem: `No clause for ${describeAssertion(a)}` });
      continue;
    }
    let next: string | null = null;
    if (a.kind === "phrase") {
      next = a.expect && a.example ? `${clause.text} ${a.example}` : null;
    } else {
      // Limits move the term to the limit itself.
      const writer = WRITERS[a.feature];
      next = writer ? writer(clause, target(a), doc) : null;
    }
    if (!next || next === clause.text) {
      rejected.push({ clause: clause.id, problem: `No template could write ${describeAssertion(a)}` });
      continue;
    }
    clause.text = next.replace(/\s{2,}/g, " ").trim();
    const after = evaluateAssertion(doc, a);
    if (!after.pass && !(a.kind === "feature" && satisfies(a.op, a.value, after.actual))) {
      rejected.push({ clause: clause.id, problem: `Template did not satisfy ${describeAssertion(a)}` });
    }
    const prev = edits.get(clause.id);
    edits.set(clause.id, {
      clause: clause.id,
      newText: clause.text,
      reason: [prev?.reason, `${m.id}: ${m.text}`].filter(Boolean).join("; "),
      memoryRefs: [...new Set([...(prev?.memoryRefs ?? []), m.id])],
    });
  }
  const finalEdits = [...edits.values()].map((e) => ({ ...e, newText: doc.find((c) => c.id === e.clause)!.text }));
  return {
    matterId,
    model: "rules",
    variant: "rules",
    clauses: doc,
    edits: finalEdits,
    summary: finalEdits.length ? `Applied ${finalEdits.length} client position${finalEdits.length === 1 ? "" : "s"} from memory.` : "No memory item applied.",
    questions: [],
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0, calls: 0 },
    rejectedEdits: rejected,
  };
}
