// Structured output the agent must return, as JSON Schema for the providers and
// as zod for validation on our side.

import { z } from "zod";

export type EditTool = "spans" | "rewrite";

const refs = { type: "array", items: { type: "string" }, description: "Ids of the memory items behind this edit, [] if none." };

export function outputJsonSchema(tool: EditTool): Record<string, unknown> {
  const edit =
    tool === "spans"
      ? {
          type: "object",
          properties: {
            clause: { type: "string", description: "Clause number exactly as shown, e.g. 8.1" },
            find: { type: "string", description: "Exact text to replace, copied from the clause. Empty string appends replace to the end of the clause." },
            replace: { type: "string", description: "Replacement text. Empty string deletes the found text." },
            reason: { type: "string" },
            memory_refs: refs,
          },
          required: ["clause", "find", "replace", "reason", "memory_refs"],
          additionalProperties: false,
        }
      : {
          type: "object",
          properties: {
            clause: { type: "string", description: "Clause number exactly as shown, e.g. 8.1" },
            new_text: { type: "string", description: "Full revised text of the clause body, without the number and heading." },
            reason: { type: "string" },
            memory_refs: refs,
          },
          required: ["clause", "new_text", "reason", "memory_refs"],
          additionalProperties: false,
        };
  return {
    type: "object",
    properties: {
      edits: { type: "array", items: edit },
      summary: { type: "string", description: "Note to the client: what changed, what was left alone but matters, open points." },
      questions: { type: "array", items: { type: "string" }, description: "Questions for the lawyer or the client, [] if none." },
    },
    required: ["edits", "summary", "questions"],
    additionalProperties: false,
  };
}

export const SpanEdit = z.object({
  clause: z.string(),
  find: z.string(),
  replace: z.string(),
  reason: z.string(),
  memory_refs: z.array(z.string()),
});

export const RewriteEdit = z.object({
  clause: z.string(),
  new_text: z.string(),
  reason: z.string(),
  memory_refs: z.array(z.string()),
});

export const SpanOutput = z.object({ edits: z.array(SpanEdit), summary: z.string(), questions: z.array(z.string()) });
export const RewriteOutput = z.object({ edits: z.array(RewriteEdit), summary: z.string(), questions: z.array(z.string()) });

export type SpanOutputT = z.infer<typeof SpanOutput>;
export type RewriteOutputT = z.infer<typeof RewriteOutput>;

/** Pull the first JSON object out of a model reply that may wrap it in prose or a code fence. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("No JSON object in the model reply.");
  return JSON.parse(candidate.slice(start, end + 1));
}
