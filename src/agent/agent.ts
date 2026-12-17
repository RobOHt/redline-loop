// The redlining agent and its harness.
//
// One call drafts the redline as structured edits. The harness applies the edits
// deterministically, rejects the ones that do not fit the document, and, in the
// audit variants, runs the markup audit and gives the model one chance to fix
// what it found, the way the launch film's agent catches "Draft still renews
// automatically" before the lawyer sees the draft.

import type { AgentDraft, AgentEdit, AuditFinding, Clause } from "../core/types";
import { markupAudit } from "../core/audit";
import { normalize } from "../core/text";
import type { ModelSpec } from "./models";
import { ModelError } from "./errors";
import type { ChatMessage, ModelCaller, ModelResponse } from "./providers";
import { auditFixPrompt, systemPrompt, userPrompt, type AgentInput, type MemoryMode } from "./prompt";
import { RewriteOutput, SpanOutput, extractJson, outputJsonSchema, type EditTool } from "./schema";

export interface VariantSpec {
  id: string;
  label: string;
  memory: MemoryMode;
  tool: EditTool;
  auditFix: boolean;
}

export const VARIANTS: VariantSpec[] = [
  { id: "no-memory", label: "No memory", memory: "none", tool: "spans", auditFix: false },
  { id: "notes", label: "Memory as plain notes", memory: "notes", tool: "spans", auditFix: false },
  { id: "structured", label: "Structured memory with provenance", memory: "structured", tool: "spans", auditFix: false },
  { id: "structured-audit", label: "Structured memory and audit fix pass", memory: "structured", tool: "spans", auditFix: true },
  { id: "rewrite-audit", label: "Whole clause rewrites and audit fix pass", memory: "structured", tool: "rewrite", auditFix: true },
];

export function variantById(id: string): VariantSpec {
  const v = VARIANTS.find((x) => x.id === id);
  if (!v) throw new Error(`Unknown variant ${id}`);
  return v;
}

export interface RawEdit {
  clause: string;
  find?: string;
  replace?: string;
  new_text?: string;
  reason: string;
  memory_refs: string[];
}

const cleanId = (id: string) => id.replace(/^\s*(?:section|clause|§)\s*/i, "").replace(/[.\s]+$/, "").trim();

function looseFind(text: string, find: string): number {
  const exact = text.indexOf(find);
  if (exact !== -1) return exact;
  const norm = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const i = norm(text).indexOf(norm(find));
  return i;
}

/** Apply edits to the clauses as received. Edits that do not fit are returned as rejected. */
export function applyEdits(original: Clause[], edits: RawEdit[], tool: EditTool, memoryIds: Set<string>) {
  const clauses = original.map((c) => ({ ...c }));
  const byId = new Map(clauses.map((c) => [c.id, c]));
  const rejected: { clause: string; problem: string }[] = [];
  const merged = new Map<string, AgentEdit>();
  for (const e of edits) {
    const id = cleanId(e.clause);
    const c = byId.get(id);
    if (!c) {
      rejected.push({ clause: e.clause, problem: "No clause with this number." });
      continue;
    }
    if (tool === "rewrite") {
      c.text = (e.new_text ?? "").trim();
    } else {
      const find = e.find ?? "";
      const replace = e.replace ?? "";
      if (find === "") {
        c.text = `${c.text.trim()} ${replace.trim()}`.trim();
      } else {
        const at = looseFind(c.text, find);
        if (at === -1) {
          rejected.push({ clause: id, problem: `Text to replace not found: "${find.slice(0, 80)}"` });
          continue;
        }
        c.text = (c.text.slice(0, at) + replace + c.text.slice(at + find.length)).replace(/\s{2,}/g, " ").replace(/\s+([.,;])/g, "$1").trim();
      }
    }
    const refs = e.memory_refs.map((r) => r.trim()).filter((r) => memoryIds.has(r));
    const prev = merged.get(id);
    merged.set(id, {
      clause: id,
      newText: c.text,
      reason: prev ? `${prev.reason} ${e.reason}`.trim() : e.reason,
      memoryRefs: [...new Set([...(prev?.memoryRefs ?? []), ...refs])],
    });
  }
  // Drop edits that ended up back at the original wording.
  const origById = new Map(original.map((c) => [c.id, c.text]));
  const finalEdits = [...merged.values()]
    .map((e) => ({ ...e, newText: byId.get(e.clause)!.text }))
    .filter((e) => normalize(e.newText) !== normalize(origById.get(e.clause) ?? ""));
  return { clauses, edits: finalEdits, rejected };
}

function parseOutput(text: string, tool: EditTool) {
  const json = extractJson(text);
  const parsed = tool === "spans" ? SpanOutput.safeParse(json) : RewriteOutput.safeParse(json);
  if (!parsed.success) throw new ModelError(`Reply did not match the schema: ${parsed.error.issues[0]?.message ?? "invalid"}`, "parse");
  return parsed.data as { edits: RawEdit[]; summary: string; questions: string[] };
}

export interface RunOptions {
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  /** Called with progress text, for the live demo. */
  onProgress?: (msg: string) => void;
}

export async function runAgent(
  input: AgentInput & { matterId: string },
  variant: VariantSpec,
  model: ModelSpec,
  caller: ModelCaller,
  opts: RunOptions = {},
): Promise<AgentDraft> {
  const memory = variant.memory === "none" ? [] : input.memory;
  const promptInput = { ...input, memory };
  const schema = outputJsonSchema(variant.tool);
  const system = systemPrompt(variant.tool, variant.memory);
  const messages: ChatMessage[] = [{ role: "user", content: userPrompt(promptInput, variant.memory) }];
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0, latencyMs: 0, calls: 0 };
  const memoryIds = new Set(memory.map((m) => m.id));

  const ask = async (): Promise<{ out: ReturnType<typeof parseOutput>; raw: ModelResponse }> => {
    for (let attempt = 0; ; attempt++) {
      const raw = await caller(model, { system, messages, schema, maxTokens: opts.maxTokens ?? 16000, effort: opts.effort ?? "medium" });
      usage.inputTokens += raw.inputTokens;
      usage.outputTokens += raw.outputTokens;
      usage.costUsd += raw.costUsd;
      usage.latencyMs += raw.latencyMs;
      usage.calls += 1;
      try {
        return { out: parseOutput(raw.text, variant.tool), raw };
      } catch (err) {
        if (attempt >= 1) throw err;
        messages.push({ role: "assistant", content: raw.text || "(empty reply)" });
        messages.push({ role: "user", content: `That reply could not be used (${(err as Error).message}). Reply again with only the JSON object in the required format.` });
      }
    }
  };

  opts.onProgress?.("Drafting the redline");
  let { out, raw } = await ask();
  let applied = applyEdits(input.clauses, out.edits, variant.tool, memoryIds);
  let auditBeforeFix: AuditFinding[] | undefined;

  if (variant.auditFix) {
    const findings = markupAudit(input.clauses, applied.clauses, memory);
    const rejectedNotes: AuditFinding[] = applied.rejected.map((r, i) => ({ id: `rejected:${i}`, kind: "drafting", severity: "error", clause: r.clause, message: `Edit could not be applied: ${r.problem}` }));
    const all = [...findings, ...rejectedNotes];
    auditBeforeFix = all;
    if (all.length > 0) {
      opts.onProgress?.(`Markup audit found ${all.length} issue${all.length === 1 ? "" : "s"}; fixing`);
      messages.push({ role: "assistant", content: raw.text });
      messages.push({ role: "user", content: auditFixPrompt(all) });
      ({ out, raw } = await ask());
      applied = applyEdits(input.clauses, out.edits, variant.tool, memoryIds);
    }
  }

  return {
    matterId: input.matterId,
    model: model.key,
    variant: variant.id,
    clauses: applied.clauses,
    edits: applied.edits,
    summary: out.summary,
    questions: out.questions,
    auditBeforeFix,
    usage,
    rejectedEdits: applied.rejected,
  };
}
