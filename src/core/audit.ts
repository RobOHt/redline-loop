// The markup audit: checks a redlined draft before a lawyer sees it.
//
// Memory checks evaluate every client memory item that applies to the matter
// against the draft, the way the launch film's audit flags "Client requires
// written opt-in. Draft still renews automatically." Drafting checks catch the
// mechanical slips agents make in redlines: a number written as "thirty (60)",
// a reference to a section that does not exist, a capitalized term introduced
// without a definition, a clause emptied instead of marked [Reserved].

import type { AuditFinding, Clause, DocumentType, MemoryItem } from "./types";
import { describeAssertion, evaluateAssertion, extractFromDocument, formatValue } from "./features";
import { normalize, numberMismatches } from "./text";
import { redlineDiff } from "./diff";

/** Memory items that apply to a matter: active, right document type, and exceptions only for their own matter. */
export function applicableMemory(memory: MemoryItem[], client: string, docType: DocumentType, matterId?: string): MemoryItem[] {
  return memory.filter(
    (m) =>
      m.client === client &&
      m.status === "active" &&
      (!m.docTypes || m.docTypes.includes(docType)) &&
      (m.kind !== "exception" || m.matterId === matterId),
  );
}

/**
 * Exceptions override the standing item on the same term for their matter, so
 * the effective set drops a standing item when an exception covers its term.
 */
export function effectiveMemory(items: MemoryItem[]): MemoryItem[] {
  const keyOf = (m: MemoryItem) => (m.assertion.kind === "feature" ? `f:${m.assertion.feature}` : `p:${m.assertion.label.toLowerCase()}`);
  const excepted = new Set(items.filter((m) => m.kind === "exception").map(keyOf));
  return items.filter((m) => m.kind === "exception" || !excepted.has(keyOf(m)));
}

export function memoryFindings(draft: Clause[], items: MemoryItem[]): AuditFinding[] {
  const out: AuditFinding[] = [];
  for (const m of effectiveMemory(items)) {
    const a = m.assertion;
    const r = evaluateAssertion(draft, a);
    if (r.pass) continue;
    // A limit on a term the contract does not contain does not apply.
    if (a.kind === "feature" && r.actual === null && a.op !== "eq") continue;
    if (a.kind === "phrase" && !a.expect && !r.clause) continue;
    const found =
      a.kind === "feature"
        ? `the draft has ${formatValue(a.feature, r.actual)}`
        : a.expect
          ? "the draft does not say this"
          : "the draft still says this";
    out.push({
      id: `memory:${m.id}`,
      kind: "memory",
      severity: "error",
      clause: r.clause,
      memoryId: m.id,
      message: `${m.text} (${describeAssertion(a)}), but ${found}.`,
      evidence: r.evidence,
    });
  }
  return out;
}

const STOP_TERMS = new Set([
  "This Agreement", "The Agreement", "In No Event", "United States", "Each Party", "The Parties", "Order Form", "Effective Date",
]);

function definedTerms(clauses: Clause[]): Set<string> {
  const out = new Set<string>();
  for (const c of clauses) {
    for (const m of c.text.matchAll(/["“]([A-Z][A-Za-z ]{1,40})["”]/g)) out.add(m[1].trim());
    out.add(c.heading);
  }
  return out;
}

export function draftingFindings(original: Clause[], draft: Clause[]): AuditFinding[] {
  const out: AuditFinding[] = [];
  const ids = new Set(draft.map((c) => c.id));
  const topLevel = new Set(draft.map((c) => c.id.split(".")[0]));
  const originalById = new Map(original.map((c) => [c.id, c]));
  const originalText = normalize(original.map((c) => c.text).join(" "));
  const defined = definedTerms(draft);

  for (const c of draft) {
    const before = originalById.get(c.id)?.text ?? "";
    if (normalize(before) === normalize(c.text)) continue;
    const inserted = redlineDiff(before, c.text)
      .filter((s) => s.type === "insert")
      .map((s) => s.text)
      .join(" ");

    for (const mm of numberMismatches(c.text)) {
      if (!numberMismatches(before).some((b) => b.text === mm.text)) {
        out.push({ id: `number:${c.id}:${mm.text}`, kind: "drafting", severity: "error", clause: c.id, message: `"${mm.text}" says ${mm.word} in words and ${mm.digits} in digits.`, evidence: c.text });
      }
    }

    for (const m of c.text.matchAll(/\bSections?\s+(\d+(?:\.\d+)*)(?:\s*(?:and|or|,)\s*(\d+(?:\.\d+)*))?/g)) {
      for (const ref of [m[1], m[2]].filter(Boolean) as string[]) {
        if (!ids.has(ref) && !topLevel.has(ref)) {
          out.push({ id: `xref:${c.id}:${ref}`, kind: "drafting", severity: "warning", clause: c.id, message: `Refers to Section ${ref}, which this document does not have.`, evidence: c.text });
        }
      }
    }

    const seen = new Set<string>();
    for (const m of inserted.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g)) {
      const term = m[1];
      if (seen.has(term) || STOP_TERMS.has(term) || defined.has(term)) continue;
      seen.add(term);
      if (originalText.includes(term.toLowerCase())) continue;
      const startsSentence = new RegExp(`(?:^|[.;:]\\s+)${term}\\b`).test(c.text);
      if (startsSentence && !term.includes(" ")) continue;
      out.push({ id: `term:${c.id}:${term}`, kind: "drafting", severity: "warning", clause: c.id, message: `"${term}" is capitalized like a defined term but is not defined anywhere in the document.`, evidence: c.text });
    }

    if (/\b(\w+)\s+\1\b/i.test(inserted)) {
      const w = inserted.match(/\b(\w+)\s+\1\b/i)![0];
      out.push({ id: `dup:${c.id}`, kind: "drafting", severity: "warning", clause: c.id, message: `Repeated word "${w}".`, evidence: c.text });
    }

    if (!c.text.trim() && before.trim()) {
      out.push({ id: `empty:${c.id}`, kind: "drafting", severity: "warning", clause: c.id, message: "Clause text was deleted entirely; mark it [Reserved] so the numbering and cross references still hold.", evidence: before });
    }

    const opens = (c.text.match(/\(/g) ?? []).length;
    const closes = (c.text.match(/\)/g) ?? []).length;
    if (opens !== closes) {
      out.push({ id: `paren:${c.id}`, kind: "drafting", severity: "warning", clause: c.id, message: "Unbalanced parentheses.", evidence: c.text });
    }
  }
  return out;
}

export function markupAudit(original: Clause[], draft: Clause[], memory: MemoryItem[]): AuditFinding[] {
  return [...memoryFindings(draft, memory), ...draftingFindings(original, draft)];
}

/** Share of applicable memory items the draft satisfies. */
export function memoryCompliance(draft: Clause[], items: MemoryItem[]): { passed: number; total: number } {
  const effective = effectiveMemory(items);
  const failing = new Set(memoryFindings(draft, effective).map((f) => f.memoryId));
  const relevant = effective.filter((m) => {
    if (m.assertion.kind !== "feature" || m.assertion.op === "eq") return true;
    return extractFromDocument(draft, m.assertion.feature).value !== null;
  });
  return { passed: relevant.filter((m) => !failing.has(m.id)).length, total: relevant.length };
}
