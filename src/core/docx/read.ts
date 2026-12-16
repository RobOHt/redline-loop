// Reads tracked changes out of a .docx.
//
// Every piece of text is tagged with the author of the insertion and of the
// deletion that wrap it, if any. A "view" then accepts the revisions of some
// authors and rejects the rest, which gives three versions of the same file:
//   original   reject everything (the counterparty's paper),
//   agent      accept only the agent's revisions,
//   final      accept everything (the lawyer's final).
// That works when a lawyer edits the agent's draft in Word with Track Changes on,
// including when the lawyer edits inside an insertion the agent made.

import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";
import type { Clause } from "../types";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export interface TextPiece {
  text: string;
  insAuthor?: string;
  delAuthor?: string;
}

export interface DocxParagraph {
  index: number;
  pieces: TextPiece[];
}

export interface ParsedDocx {
  paragraphs: DocxParagraph[];
  authors: string[];
}

type Node = { nodeType: number; localName?: string | null; namespaceURI?: string | null; childNodes?: ArrayLike<Node>; textContent?: string | null; getAttributeNS?: (ns: string, name: string) => string | null; getAttribute?: (name: string) => string | null };

function attr(el: Node, name: string): string | undefined {
  const v = el.getAttributeNS?.(W_NS, name) ?? el.getAttribute?.(`w:${name}`) ?? null;
  return v ?? undefined;
}

function children(el: Node): Node[] {
  const out: Node[] = [];
  const list = el.childNodes;
  if (!list) return out;
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

const SKIP = new Set(["pPr", "rPr", "instrText", "delInstrText", "fldChar", "bookmarkStart", "bookmarkEnd", "proofErr", "commentRangeStart", "commentRangeEnd", "commentReference", "footnoteReference", "endnoteReference", "lastRenderedPageBreak", "drawing", "pict", "object"]);

function walk(node: Node, ctx: { ins?: string; del?: string }, out: TextPiece[]): void {
  for (const ch of children(node)) {
    if (ch.nodeType !== 1) continue;
    const name = ch.localName ?? "";
    if (SKIP.has(name)) continue;
    if (name === "ins" || name === "moveTo") {
      walk(ch, { ...ctx, ins: attr(ch, "author") ?? "Unknown" }, out);
    } else if (name === "del" || name === "moveFrom") {
      walk(ch, { ...ctx, del: attr(ch, "author") ?? "Unknown" }, out);
    } else if (name === "t" || name === "delText") {
      const text = ch.textContent ?? "";
      if (text) out.push({ text, insAuthor: ctx.ins, delAuthor: ctx.del });
    } else if (name === "tab" || name === "br" || name === "cr") {
      out.push({ text: " ", insAuthor: ctx.ins, delAuthor: ctx.del });
    } else if (name === "noBreakHyphen") {
      out.push({ text: "-", insAuthor: ctx.ins, delAuthor: ctx.del });
    } else if (name === "txbxContent") {
      continue;
    } else {
      walk(ch, ctx, out);
    }
  }
}

function collectParagraphs(node: Node, out: Node[]): void {
  for (const ch of children(node)) {
    if (ch.nodeType !== 1) continue;
    if (ch.localName === "p") out.push(ch);
    else if (ch.localName !== "txbxContent") collectParagraphs(ch, out);
  }
}

export function parseDocumentXml(xml: string): ParsedDocx {
  const doc = new DOMParser().parseFromString(xml, "text/xml") as unknown as Node & { documentElement: Node };
  const bodies: Node[] = [];
  const findBody = (n: Node) => {
    for (const ch of children(n)) {
      if (ch.nodeType !== 1) continue;
      if (ch.localName === "body") bodies.push(ch);
      else findBody(ch);
    }
  };
  findBody(doc.documentElement);
  const paras: Node[] = [];
  for (const b of bodies) collectParagraphs(b, paras);
  const authors = new Set<string>();
  const paragraphs = paras.map((p, index) => {
    const pieces: TextPiece[] = [];
    walk(p, {}, pieces);
    for (const piece of pieces) {
      if (piece.insAuthor) authors.add(piece.insAuthor);
      if (piece.delAuthor) authors.add(piece.delAuthor);
    }
    return { index, pieces };
  });
  return { paragraphs, authors: [...authors] };
}

export async function parseDocx(bytes: ArrayBuffer | Uint8Array): Promise<ParsedDocx> {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Not a Word document: word/document.xml is missing.");
  return parseDocumentXml(await file.async("string"));
}

/** Text of a paragraph with the revisions of the accepted authors applied and the rest rejected. */
export function viewText(p: DocxParagraph, accepted: (author: string) => boolean): string {
  let s = "";
  for (const piece of p.pieces) {
    const insOk = piece.insAuthor === undefined || accepted(piece.insAuthor);
    const delApplied = piece.delAuthor !== undefined && accepted(piece.delAuthor);
    if (insOk && !delApplied) s += piece.text;
  }
  return s.replace(/\s+/g, " ").trim();
}

const PREFIX = /^\s*(?:Section\s+)?(\d+(?:\.\d+)*)\.?\s+([A-Z][^.]{0,80}?)\.\s+/;

/** Split "9.1 Limitation of Liability. Each party..." into its parts. */
export function splitClausePrefix(text: string): { id: string; heading: string; body: string } | null {
  const m = text.match(PREFIX);
  if (!m) return null;
  return { id: m[1], heading: m[2].trim(), body: text.slice(m[0].length).trim() };
}

export interface ClauseViews {
  title: string;
  authors: string[];
  original: Clause[];
  agent: Clause[];
  final: Clause[];
}

/**
 * Turn a parsed file into three clause lists. The first paragraph that has no
 * clause number is taken as the title; other unnumbered paragraphs become
 * clauses named after their position.
 */
export function clauseViews(parsed: ParsedDocx, isAgent: (author: string) => boolean): ClauseViews {
  const rows = parsed.paragraphs
    .map((p) => {
      const o = viewText(p, () => false);
      const a = viewText(p, isAgent);
      const f = viewText(p, () => true);
      return { p, o, a, f, head: splitClausePrefix(f) ?? splitClausePrefix(a) ?? splitClausePrefix(o) };
    })
    .filter((r) => r.o || r.a || r.f);
  const firstNumbered = rows.findIndex((r) => r.head);
  // Unnumbered paragraphs before the first numbered clause are front matter
  // (title, parties). Without any numbered clause, only the first paragraph is.
  const frontMatterEnd = firstNumbered === -1 ? Math.min(1, rows.length) : firstNumbered;
  const title = rows.length && frontMatterEnd > 0 ? rows[0].f || rows[0].a || rows[0].o : "";
  const original: Clause[] = [];
  const agent: Clause[] = [];
  const final: Clause[] = [];
  const strip = (t: string) => splitClausePrefix(t)?.body ?? t;
  for (const r of rows.slice(frontMatterEnd)) {
    if (r.head) {
      original.push({ id: r.head.id, heading: r.head.heading, text: strip(r.o) });
      agent.push({ id: r.head.id, heading: r.head.heading, text: strip(r.a) });
      final.push({ id: r.head.id, heading: r.head.heading, text: strip(r.f) });
    } else {
      const id = `p${r.p.index + 1}`;
      original.push({ id, heading: "", text: r.o });
      agent.push({ id, heading: "", text: r.a });
      final.push({ id, heading: "", text: r.f });
    }
  }
  return { title, authors: parsed.authors, original, agent, final };
}
