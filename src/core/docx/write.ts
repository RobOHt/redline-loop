// Writes a contract as a real .docx with tracked changes and margin comments.
//
// Insertions and deletions are w:ins and w:del revisions with an author and a
// date, so Word shows them as tracked changes that can be accepted or rejected.
// Each agent edit gets a Word comment holding its reason and the memory item it
// came from. Track Changes is switched on in settings.xml, so a lawyer who opens
// the file and edits it produces tracked revisions under their own name.

import JSZip from "jszip";
import type { Clause } from "../types";
import { redlineDiff, type Segment } from "../diff";

export interface DocxClause {
  id: string;
  heading: string;
  /** Text before the revision. */
  before: string;
  /** Text after the revision. Equal to before when the clause is untouched. */
  after: string;
  /** Margin comment attached to the revision, if any. */
  comment?: string;
}

export interface DocxOptions {
  title: string;
  subtitle?: string;
  author: string;
  date: string;
  clauses: DocxClause[];
}

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function run(text: string, opts: { bold?: boolean; del?: boolean } = {}): string {
  if (!text) return "";
  const rPr = opts.bold ? "<w:rPr><w:b/></w:rPr>" : "";
  const tag = opts.del ? "w:delText" : "w:t";
  return `<w:r>${rPr}<${tag} xml:space="preserve">${escapeXml(text)}</${tag}></w:r>`;
}

interface Counter {
  rev: number;
  comment: number;
}

function paragraphXml(c: DocxClause, author: string, date: string, ids: Counter, comments: string[]): string {
  const prefix = run(`${c.id} ${c.heading}. `, { bold: true });
  const segments: Segment[] = c.before === c.after ? [{ type: "equal", text: c.before }] : redlineDiff(c.before, c.after);
  const changed = segments.some((s) => s.type !== "equal");
  let commentId: number | null = null;
  if (changed && c.comment) {
    commentId = ids.comment++;
    comments.push(
      `<w:comment w:id="${commentId}" w:author="${escapeXml(author)}" w:date="${date}" w:initials="RL"><w:p><w:r><w:t xml:space="preserve">${escapeXml(c.comment)}</w:t></w:r></w:p></w:comment>`,
    );
  }
  let bodyXml = "";
  let opened = false;
  for (const s of segments) {
    if (s.type !== "equal" && commentId !== null && !opened) {
      bodyXml += `<w:commentRangeStart w:id="${commentId}"/>`;
      opened = true;
    }
    if (s.type === "equal") bodyXml += run(s.text);
    else if (s.type === "delete") bodyXml += `<w:del w:id="${ids.rev++}" w:author="${escapeXml(author)}" w:date="${date}">${run(s.text, { del: true })}</w:del>`;
    else bodyXml += `<w:ins w:id="${ids.rev++}" w:author="${escapeXml(author)}" w:date="${date}">${run(s.text)}</w:ins>`;
  }
  if (opened && commentId !== null) {
    bodyXml += `<w:commentRangeEnd w:id="${commentId}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${commentId}"/></w:r>`;
  }
  return `<w:p><w:pPr><w:spacing w:after="160"/><w:jc w:val="both"/></w:pPr>${prefix}${bodyXml}</w:p>`;
}

export function buildDocumentXml(opts: DocxOptions, comments: string[]): string {
  const ids: Counter = { rev: 1, comment: 0 };
  const title = `<w:p><w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/></w:pPr>${run(opts.title)}</w:p>`;
  const subtitle = opts.subtitle
    ? `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="320"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${escapeXml(opts.subtitle)}</w:t></w:r></w:p>`
    : "";
  const body = opts.clauses.map((c) => paragraphXml(c, opts.author, opts.date, ids, comments)).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="${W_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${title}${subtitle}${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  );
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia" w:eastAsia="Georgia"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:caps/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>
</w:styles>`;

const SETTINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${W_NS}"><w:trackRevisions/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

function coreXml(title: string, author: string, date: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(title)}</dc:title><dc:creator>${escapeXml(author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${date}</dcterms:created></cp:coreProperties>`;
}

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Redline Loop</Application></Properties>`;

/** Build the .docx bytes. */
export async function writeDocx(opts: DocxOptions): Promise<Uint8Array> {
  const comments: string[] = [];
  const documentXml = buildDocumentXml(opts, comments);
  const commentsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="${W_NS}">${comments.join("")}</w:comments>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", ROOT_RELS);
  zip.file("word/_rels/document.xml.rels", DOC_RELS);
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", STYLES);
  zip.file("word/settings.xml", SETTINGS);
  zip.file("word/comments.xml", commentsXml);
  zip.file("docProps/core.xml", coreXml(opts.title, opts.author, opts.date));
  zip.file("docProps/app.xml", APP);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** Pair original and revised clauses for writing a redline. */
export function pairClauses(original: Clause[], revised: Clause[], comments: Record<string, string> = {}): DocxClause[] {
  const byId = new Map(revised.map((c) => [c.id, c]));
  return original.map((o) => {
    const r = byId.get(o.id);
    return { id: o.id, heading: o.heading, before: o.text, after: r ? r.text : o.text, comment: comments[o.id] };
  });
}
