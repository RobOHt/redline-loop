// Shapes of the experiment results the web app reads. No Node imports here, so
// the browser bundle can share them with the pipeline.

import type { AgentDraft, MatterMetrics } from "./types";
import type { summarizeMetrics } from "./compare";

export type Policy = "frozen" | "naive" | "scoped";

export interface RunConfig {
  id: string;
  experiment: "baseline" | "context" | "tool" | "models" | "loop";
  variant: string;
  model: string;
  policy: Policy;
  repeat: number;
}

export interface RunFile {
  config: RunConfig;
  startedAt?: string;
  finishedAt?: string;
  drafts: AgentDraft[];
  errors: { matterId: string; error: string }[];
}

export interface MatterScore {
  matterId: string;
  client: string;
  index: number;
  metrics: MatterMetrics;
  compliance: { passed: number; total: number };
  draftingFindings: number;
  auditFixed: number;
  costUsd: number;
  latencyMs: number;
  calls: number;
  rejectedEdits: number;
}

export interface RunSummary {
  id: string;
  experiment: RunConfig["experiment"];
  variant: string;
  model: string;
  policy: Policy;
  repeat: number;
  summary: ReturnType<typeof summarizeMetrics>;
  compliance: { passed: number; total: number };
  costUsd: number;
  latencyMs: number;
  meanLatencyMs: number;
  calls: number;
  errors: { matterId: string; error: string }[];
  matters: MatterScore[];
}

export interface SummaryFile {
  generatedAt: string;
  runs: RunSummary[];
}
