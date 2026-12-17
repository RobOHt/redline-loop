// Word level redline diff, cleaned up the way a lawyer would mark it.
//
// A raw token diff of "shall be unlimited." against "shall not exceed twelve (12)
// months." interleaves tiny deletions and insertions around shared spaces. Lawyers
// strike whole phrases, so short equal runs (spaces, a single short word) caught
// between two changes are folded into the change, and every change is shown as
// one deletion followed by one insertion.

import { diffArrays } from "diff";
import { countWords, tokenize } from "./text";

export type Segment = { type: "equal" | "delete" | "insert"; text: string };

interface Op {
  type: "equal" | "delete" | "insert";
  tokens: string[];
}

function isSmallBridge(tokens: string[]): boolean {
  const text = tokens.join("");
  if (!text.trim()) return true;
  const words = text.match(/[A-Za-z0-9]+/g) ?? [];
  return words.length <= 1 && text.trim().length <= 4;
}

/** Merge adjacent ops of the same type. */
function coalesce(ops: Op[]): Op[] {
  const out: Op[] = [];
  for (const op of ops) {
    if (op.tokens.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.type === op.type) last.tokens.push(...op.tokens);
    else out.push({ type: op.type, tokens: [...op.tokens] });
  }
  return out;
}

/** Collapse runs of changes (with small bridges) into one delete plus one insert. */
function cleanup(ops: Op[]): Op[] {
  const out: Op[] = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === "equal") {
      out.push(ops[i]);
      i++;
      continue;
    }
    const del: string[] = [];
    const ins: string[] = [];
    let j = i;
    while (j < ops.length) {
      const op = ops[j];
      if (op.type === "delete") del.push(...op.tokens);
      else if (op.type === "insert") ins.push(...op.tokens);
      else {
        const next = ops[j + 1];
        if (next && next.type !== "equal" && isSmallBridge(op.tokens)) {
          del.push(...op.tokens);
          ins.push(...op.tokens);
        } else break;
      }
      j++;
    }
    // Leave shared leading and trailing whitespace outside the change.
    const lead: string[] = [];
    while (del.length && ins.length && /^\s+$/.test(del[0]) && del[0] === ins[0]) {
      lead.push(del.shift()!);
      ins.shift();
    }
    const trail: string[] = [];
    while (del.length && ins.length && /^\s+$/.test(del[del.length - 1]) && del[del.length - 1] === ins[ins.length - 1]) {
      trail.unshift(del.pop()!);
      ins.pop();
    }
    if (lead.length) out.push({ type: "equal", tokens: lead });
    if (del.length) out.push({ type: "delete", tokens: del });
    if (ins.length) out.push({ type: "insert", tokens: ins });
    if (trail.length) out.push({ type: "equal", tokens: trail });
    i = j;
  }
  return coalesce(out);
}

const opens = (tokens: string[]) => tokens.filter((t) => t === "(").length - tokens.filter((t) => t === ")").length;

/**
 * "twelve (12) months" against "six (6) months" shares the closing parenthesis,
 * which leaves "twelve (12" struck. Pull a shared ")" into a change that opened
 * a parenthesis on both sides, so the strike covers "twelve (12)".
 */
function closeParens(ops: Op[]): Op[] {
  for (let i = 0; i + 2 < ops.length; i++) {
    const [d, n, e] = [ops[i], ops[i + 1], ops[i + 2]];
    if (d.type === "delete" && n.type === "insert" && e.type === "equal" && e.tokens[0] === ")" && opens(d.tokens) > 0 && opens(n.tokens) > 0) {
      d.tokens.push(")");
      n.tokens.push(")");
      e.tokens.shift();
    }
  }
  return ops.filter((op) => op.tokens.length > 0);
}

export function redlineDiff(oldText: string, newText: string): Segment[] {
  if (oldText === newText) return oldText ? [{ type: "equal", text: oldText }] : [];
  const a = tokenize(oldText);
  const b = tokenize(newText);
  const raw = diffArrays(a, b);
  const ops: Op[] = raw.map((c) => ({ type: c.added ? "insert" : c.removed ? "delete" : "equal", tokens: c.value }));
  return closeParens(cleanup(coalesce(ops))).map((op) => ({ type: op.type, text: op.tokens.join("") }));
}

/** Words inserted plus words deleted: the size of a redline. */
export function redlineSize(oldText: string, newText: string): number {
  return redlineDiff(oldText, newText)
    .filter((s) => s.type !== "equal")
    .reduce((n, s) => n + countWords(s.text), 0);
}

/** Text after accepting (insertions kept) or rejecting (deletions kept) the segments. */
export function applySegments(segments: Segment[], accept: boolean): string {
  return segments
    .filter((s) => s.type === "equal" || (accept ? s.type === "insert" : s.type === "delete"))
    .map((s) => s.text)
    .join("");
}
