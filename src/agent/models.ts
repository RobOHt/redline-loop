// Models the harness can route to. Prices are USD per million tokens, taken from
// the providers' published price lists on 2026-12-16 (Anthropic's pricing table
// and OpenRouter's /api/v1/models).

export type Provider = "anthropic" | "openrouter" | "mock";

export interface ModelSpec {
  /** Stable key used in results, e.g. "claude-sonnet-5-5". */
  key: string;
  label: string;
  provider: Provider;
  /** Model id sent to the provider. */
  id: string;
  inputPerM: number;
  outputPerM: number;
  vendor: string;
}

export const MODELS: ModelSpec[] = [
  { key: "claude-haiku-5-5", label: "Claude Haiku 5.5", provider: "anthropic", id: "claude-haiku-5-5", inputPerM: 0.1, outputPerM: 0.5, vendor: "Anthropic" },
  { key: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", provider: "anthropic", id: "claude-sonnet-5-5", inputPerM: 2, outputPerM: 10, vendor: "Anthropic" },
  { key: "claude-opus-5-5", label: "Claude Opus 5.5", provider: "anthropic", id: "claude-opus-5-5", inputPerM: 4, outputPerM: 20, vendor: "Anthropic" },
  { key: "or-claude-haiku-5-5", label: "Claude Haiku 5.5", provider: "openrouter", id: "anthropic/claude-haiku-5.5", inputPerM: 0.1, outputPerM: 0.5, vendor: "Anthropic" },
  { key: "or-claude-sonnet-5-5", label: "Claude Sonnet 5.5", provider: "openrouter", id: "anthropic/claude-sonnet-5.5", inputPerM: 2, outputPerM: 10, vendor: "Anthropic" },
  { key: "or-claude-opus-5-5", label: "Claude Opus 5.5", provider: "openrouter", id: "anthropic/claude-opus-5.5", inputPerM: 4, outputPerM: 20, vendor: "Anthropic" },
  { key: "or-gpt-6-2-sol", label: "GPT-6.2 Sol", provider: "openrouter", id: "openai/gpt-6.2-sol", inputPerM: 2, outputPerM: 10, vendor: "OpenAI" },
  { key: "or-gpt-6-luna", label: "GPT-6 Luna", provider: "openrouter", id: "openai/gpt-6-luna", inputPerM: 0.1, outputPerM: 0.5, vendor: "OpenAI" },
  { key: "or-gemini-4-hydrogen", label: "Gemini 4 Hydrogen", provider: "openrouter", id: "google/gemini-4-hydrogen", inputPerM: 1.5, outputPerM: 7.5, vendor: "Google" },
  { key: "or-deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", provider: "openrouter", id: "deepseek/deepseek-v4.1-flash-1214", inputPerM: 0.04, outputPerM: 0.22, vendor: "DeepSeek" },
  { key: "or-glm-5-3-legal", label: "GLM 5.3 FlashX Legal", provider: "openrouter", id: "z-ai/glm-5.3-flashx-legal", inputPerM: 0.37, outputPerM: 1.25, vendor: "Z.ai" },
  { key: "mock", label: "Mock (tests only)", provider: "mock", id: "mock", inputPerM: 0, outputPerM: 0, vendor: "none" },
];

export function modelByKey(key: string): ModelSpec {
  const m = MODELS.find((x) => x.key === key);
  if (!m) throw new Error(`Unknown model ${key}`);
  return m;
}

export function costUsd(m: ModelSpec, inputTokens: number, outputTokens: number): number {
  return (inputTokens * m.inputPerM + outputTokens * m.outputPerM) / 1_000_000;
}
