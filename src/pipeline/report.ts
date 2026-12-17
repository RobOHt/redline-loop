// Scores every run in results/runs/ and writes what the web app reads:
//   web/public/data/dataset.json    clients and matters
//   web/public/data/summary.json    metrics per run and per matter
//   web/public/data/runs/<id>.json  the drafts of each run
// Scoring uses the same core code the browser uses, so the numbers on the page
// and the numbers here cannot drift apart.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLIENTS, MATTERS, buildDataset } from "../data/dataset";
import { applicableMemory, memoryCompliance, markupAudit } from "../core/audit";
import { compareMatter, summarizeMetrics } from "../core/compare";
import { memoryTimeline } from "../core/memory";
import type { MatterMetrics } from "../core/types";
import type { RunFile } from "./run-experiments";

const ROOT = process.cwd();
const RUNS = join(ROOT, "results", "runs");
const OUT = join(ROOT, "web", "public", "data");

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
  experiment: string;
  variant: string;
  model: string;
  policy: string;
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

export function scoreRun(run: RunFile): RunSummary {
  const timelines = new Map(CLIENTS.map((c) => [c.id, memoryTimeline(c, MATTERS, run.config.policy)]));
  const matters: MatterScore[] = [];
  for (const d of run.drafts) {
    const m = MATTERS.find((x) => x.id === d.matterId)!;
    const memory = timelines.get(m.client)!.get(m.id)!;
    const applicable = applicableMemory(memory, m.client, m.documentType, m.id);
    const cmp = compareMatter(m, d, memory);
    const index = MATTERS.filter((x) => x.client === m.client).findIndex((x) => x.id === m.id);
    const findings = markupAudit(m.original, d.clauses, applicable);
    matters.push({
      matterId: m.id,
      client: m.client,
      index,
      metrics: cmp.metrics,
      compliance: memoryCompliance(d.clauses, applicable),
      draftingFindings: findings.filter((f) => f.kind === "drafting").length,
      auditFixed: d.auditBeforeFix ? Math.max(0, d.auditBeforeFix.length - findings.length) : 0,
      costUsd: d.usage.costUsd,
      latencyMs: d.usage.latencyMs,
      calls: d.usage.calls,
      rejectedEdits: d.rejectedEdits.length,
    });
  }
  const compliance = matters.reduce((a, x) => ({ passed: a.passed + x.compliance.passed, total: a.total + x.compliance.total }), { passed: 0, total: 0 });
  const latencyMs = matters.reduce((n, x) => n + x.latencyMs, 0);
  return {
    id: run.config.id,
    experiment: run.config.experiment,
    variant: run.config.variant,
    model: run.config.model,
    policy: run.config.policy,
    repeat: run.config.repeat,
    summary: summarizeMetrics(matters.map((x) => x.metrics)),
    compliance,
    costUsd: matters.reduce((n, x) => n + x.costUsd, 0),
    latencyMs,
    meanLatencyMs: matters.length ? latencyMs / matters.length : 0,
    calls: matters.reduce((n, x) => n + x.calls, 0),
    errors: run.errors,
    matters,
  };
}

function main() {
  mkdirSync(join(OUT, "runs"), { recursive: true });
  writeFileSync(join(OUT, "dataset.json"), JSON.stringify(buildDataset("2026-12-16T00:00:00Z")));
  const files = readdirSync(RUNS).filter((f) => f.endsWith(".json"));
  const summaries: RunSummary[] = [];
  for (const f of files) {
    const run = JSON.parse(readFileSync(join(RUNS, f), "utf8")) as RunFile;
    summaries.push(scoreRun(run));
    writeFileSync(join(OUT, "runs", f), JSON.stringify({ config: run.config, drafts: run.drafts, errors: run.errors }));
  }
  summaries.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(join(OUT, "summary.json"), JSON.stringify({ generatedAt: new Date().toISOString(), runs: summaries }, null, 1));
  for (const s of summaries) {
    console.log(
      `${s.id.padEnd(64)} F1 ${s.summary.f1.toFixed(3)}  P ${s.summary.precision.toFixed(3)}  R ${s.summary.recall.toFixed(3)}  edits left ${s.summary.lawyerEditWords.toFixed(1)}  memory ${s.compliance.passed}/${s.compliance.total}  $${s.costUsd.toFixed(3)}  ${(s.meanLatencyMs / 1000).toFixed(1)}s`,
    );
  }
}

if (process.argv[1] && /report/.test(process.argv[1])) main();
