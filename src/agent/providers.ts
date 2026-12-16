// Model callers. The same code runs in Node (experiments) and in the browser
// (the live demo, with the reviewer's own key).
//
// Server-side refusal fallbacks are deliberately not enabled: in an evaluation
// every result must come from the model it is reported under, so a refusal is
// recorded as a failed run instead of being retried on another model.

import Anthropic from "@anthropic-ai/sdk";
import { costUsd, type ModelSpec } from "./models";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ModelRequest {
  system: string;
  messages: ChatMessage[];
  schema: Record<string, unknown>;
  maxTokens: number;
  effort: "low" | "medium" | "high";
}

export interface ModelResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  stopReason: string;
  servedBy: string;
}

export type ModelCaller = (spec: ModelSpec, req: ModelRequest) => Promise<ModelResponse>;

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "truncated" | "http" | "parse",
  ) {
    super(message);
  }
}

export function anthropicCaller(apiKey: string, opts: { browser?: boolean } = {}): ModelCaller {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: opts.browser ?? false, maxRetries: 3 });
  return async (spec, req) => {
    const t0 = Date.now();
    const res = await client.messages.create({
      model: spec.id,
      max_tokens: req.maxTokens,
      system: req.system,
      messages: req.messages,
      output_config: { effort: req.effort, format: { type: "json_schema", schema: req.schema } },
    });
    const latencyMs = Date.now() - t0;
    if (res.stop_reason === "refusal") throw new ModelError(`${spec.label} declined the request.`, "refusal");
    if (res.stop_reason === "max_tokens") throw new ModelError(`${spec.label} ran out of output tokens.`, "truncated");
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const inputTokens = res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
    return {
      text,
      inputTokens,
      outputTokens: res.usage.output_tokens,
      costUsd: costUsd(spec, inputTokens, res.usage.output_tokens),
      latencyMs,
      stopReason: res.stop_reason ?? "unknown",
      servedBy: res.model,
    };
  };
}

interface OpenRouterReply {
  model?: string;
  choices?: { message?: { content?: string | null }; finish_reason?: string; native_finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string; code?: number };
}

export function openRouterCaller(apiKey: string, opts: { referer?: string; fetchImpl?: typeof fetch } = {}): ModelCaller {
  const doFetch = opts.fetchImpl ?? fetch;
  return async (spec, req) => {
    const body = (structured: boolean) => ({
      model: spec.id,
      max_tokens: req.maxTokens,
      messages: [{ role: "system", content: req.system }, ...req.messages],
      ...(structured ? { response_format: { type: "json_schema", json_schema: { name: "redline", strict: true, schema: req.schema } } } : {}),
      reasoning: { effort: req.effort },
      usage: { include: true },
    });
    const send = async (structured: boolean) => {
      const t0 = Date.now();
      const r = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": opts.referer ?? "https://roboht.github.io/redline-loop/",
          "X-Title": "Redline Loop",
        },
        body: JSON.stringify(body(structured)),
      });
      const json = (await r.json()) as OpenRouterReply;
      return { ok: r.ok, status: r.status, json, latencyMs: Date.now() - t0 };
    };
    let attempt = await send(true);
    if (!attempt.ok && attempt.status === 400 && /response_format|json_schema|structured/i.test(attempt.json.error?.message ?? "")) {
      attempt = await send(false);
    }
    for (let i = 0; i < 3 && !attempt.ok && (attempt.status === 429 || attempt.status >= 500); i++) {
      await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
      attempt = await send(true);
    }
    if (!attempt.ok) throw new ModelError(`OpenRouter ${attempt.status}: ${attempt.json.error?.message ?? "request failed"}`, "http");
    const choice = attempt.json.choices?.[0];
    const finish = choice?.finish_reason ?? "unknown";
    if (finish === "length") throw new ModelError(`${spec.label} ran out of output tokens.`, "truncated");
    if (finish === "content_filter" || choice?.native_finish_reason === "refusal") throw new ModelError(`${spec.label} declined the request.`, "refusal");
    const inputTokens = attempt.json.usage?.prompt_tokens ?? 0;
    const outputTokens = attempt.json.usage?.completion_tokens ?? 0;
    return {
      text: choice?.message?.content ?? "",
      inputTokens,
      outputTokens,
      costUsd: attempt.json.usage?.cost ?? costUsd(spec, inputTokens, outputTokens),
      latencyMs: attempt.latencyMs,
      stopReason: finish,
      servedBy: attempt.json.model ?? spec.id,
    };
  };
}

/** Deterministic stand-in for tests: the reply is computed from the request. */
export function mockCaller(reply: (req: ModelRequest, call: number) => unknown): ModelCaller {
  let call = 0;
  return async (_spec, req) => {
    const out = reply(req, call++);
    return { text: JSON.stringify(out), inputTokens: 1000, outputTokens: 200, costUsd: 0, latencyMs: 1, stopReason: "end_turn", servedBy: "mock" };
  };
}
