// Prompts for the redlining agent.
//
// The memory presentation is the main context engineering lever the experiments
// vary: no memory, memory as loose notes, or structured items with ids and
// provenance that the agent must cite. The edit tool is the tool design lever:
// rewriting whole clauses, or find and replace spans copied from the clause.

import type { AuditFinding, Clause, Client, DocumentType, MemoryItem } from "../core/types";
import type { EditTool } from "./schema";

export type MemoryMode = "none" | "notes" | "structured";

export interface AgentInput {
  client: Pick<Client, "id" | "name" | "description">;
  documentType: DocumentType;
  counterparty: string;
  title: string;
  request: string;
  clauses: Clause[];
  memory: MemoryItem[];
}

export function systemPrompt(tool: EditTool, memoryMode: MemoryMode): string {
  const editRules =
    tool === "spans"
      ? `Express each edit as a find and replace on one clause. "find" must be copied exactly from that clause's current text and should be as short as still identifies the passage; "replace" is the new wording. Use an empty "find" to add a sentence at the end of a clause, and an empty "replace" to strike text. Several edits may target the same clause; they apply in order.`
      : `Express each edit as the full revised text of one clause body, without its number and heading. Keep every sentence you are not changing word for word.`;
  const memoryRules =
    memoryMode === "structured"
      ? `The client's memory lists positions the client and its lawyers have already settled, each with an id and where it came from. Apply every item that bears on this document. In memory_refs, cite the ids of the items behind each edit, and leave it empty for edits that come from your own judgment. An item marked as an exception applies only to the matter it names.`
      : memoryMode === "notes"
        ? `Notes from the client's earlier matters describe positions the client usually takes. Apply the ones that bear on this document. Leave memory_refs empty.`
        : `You have no notes from earlier matters for this client. Leave memory_refs empty.`;
  return [
    `You are the first-pass drafting agent at a law firm. A client has sent the counterparty's contract, and you redline it on the client's behalf before a lawyer reviews and approves every change.`,
    `Redline as a careful senior associate would: change what the client's positions and request call for, keep the counterparty's wording everywhere else, and prefer a narrow edit over a rewrite. Lawyers judge a redline by whether it takes the right positions and by how little they have to fix, so an unnecessary change costs as much as a missed one. Read the client's request closely, because it can tell you a position is negotiable for this deal.`,
    memoryRules,
    editRules,
    `Use defined terms consistently with the document, keep numbers in the document's style (for example "thirty (30) days"), and only refer to sections that exist. Clause numbers must match the document exactly.`,
    `The summary is the short note the lawyer sends the client with the redline: what changed, anything left alone that still matters, and open points. Keep it under 120 words.`,
    `Reply with a single JSON object that matches the schema, and nothing else.`,
  ].join("\n\n");
}

function provenanceLine(m: MemoryItem): string {
  const p = m.provenance;
  return [p.how, p.source, p.clause ? `clause ${p.clause}` : "", p.by ? `by ${p.by}` : "", p.date].filter(Boolean).join(" · ");
}

export function memoryBlock(memory: MemoryItem[], mode: MemoryMode): string {
  if (mode === "none" || memory.length === 0) return "";
  if (mode === "notes") {
    return `Notes from earlier matters for this client:\n${memory.map((m) => `- ${m.text}`).join("\n")}`;
  }
  const lines = memory.map((m) => {
    const scope = m.kind === "exception" ? ` (exception for this matter only)` : "";
    return `- ${m.id} [${m.kind}]${scope}: ${m.text}\n  source: ${provenanceLine(m)}`;
  });
  return `Client memory:\n${lines.join("\n")}`;
}

export function documentBlock(clauses: Clause[]): string {
  return clauses.map((c) => `[${c.id}] ${c.heading ? `${c.heading}. ` : ""}${c.text}`).join("\n\n");
}

export function userPrompt(input: AgentInput, mode: MemoryMode): string {
  const parts = [
    `Client: ${input.client.name}. ${input.client.description}`,
    `Matter: ${input.title} (${input.documentType}), counterparty ${input.counterparty}.`,
    `Client's request: "${input.request}"`,
  ];
  const mem = memoryBlock(input.memory, mode);
  if (mem) parts.push(mem);
  parts.push(`Contract as received, one clause per paragraph, clause number in brackets:\n\n${documentBlock(input.clauses)}`);
  return parts.join("\n\n");
}

export function auditFixPrompt(findings: AuditFinding[]): string {
  const lines = findings.map((f) => `- ${f.clause ? `[${f.clause}] ` : ""}${f.message}`);
  return [
    `The markup audit ran on your redline and found:`,
    lines.join("\n"),
    `Return the complete corrected set of edits as one JSON object in the same format, starting again from the contract as received. Fix what the audit found unless the client's request clearly calls for leaving it, and keep the edits that were right.`,
  ].join("\n\n");
}
