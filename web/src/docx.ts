import { pairClauses, writeDocx } from "../../src/core/docx/write";
import type { AgentDraft, Matter } from "../../src/core/types";

export const AGENT_AUTHOR = "Redline Loop agent";

function save(bytes: Uint8Array, name: string) {
  const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** The agent's redline as Word tracked changes, with a margin comment per edit. */
export async function downloadAgentDraft(m: Matter, draft: AgentDraft, memoryText: Record<string, string>) {
  const comments: Record<string, string> = {};
  for (const e of draft.edits) {
    const refs = e.memoryRefs.map((r) => `${r}: ${memoryText[r] ?? ""}`.trim());
    comments[e.clause] = [refs.length ? `From memory ${refs.join("; ")}` : "Agent's judgment", e.reason].filter(Boolean).join(". ");
  }
  const bytes = await writeDocx({
    title: m.title,
    subtitle: `${m.counterparty} paper, reviewed for ${m.client === "northstar" ? "Northstar" : m.client === "halden" ? "Halden Bio" : "Quarry Robotics"}`,
    author: AGENT_AUTHOR,
    date: `${m.date}T09:00:00Z`,
    clauses: pairClauses(m.original, draft.clauses, comments),
  });
  save(bytes, `${slug(m.title)}_agent_draft.docx`);
}

/** The lawyer's final as tracked changes against the counterparty's paper. */
export async function downloadLawyerFinal(m: Matter) {
  const notes: Record<string, string> = {};
  for (const d of m.decisions) notes[d.clause] = [notes[d.clause], d.note].filter(Boolean).join("; ");
  const bytes = await writeDocx({ title: m.title, author: m.lawyer, date: `${m.date}T17:00:00Z`, clauses: pairClauses(m.original, m.lawyerFinal, notes) });
  save(bytes, `${slug(m.title)}_lawyer_final.docx`);
}
