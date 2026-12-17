// Runs the experiments and writes one JSON file per run under results/runs/.
//
//   npm run experiments -- --only baseline            rules baseline, no API key needed
//   npm run experiments -- --only context,tool,loop   needs a key
//   npm run experiments -- --only models --repeats 1
//
// Keys are read from OPENROUTER_API_KEY / ANTHROPIC_API_KEY or from
// ~/.config/openrouter/key and ~/.config/anthropic/key. Every model call is cached
// under .cache/llm/ by a hash of the request, so an interrupted run resumes
// without paying twice and a finished run can be re-scored for free.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CLIENTS, MATTERS } from "../data/dataset";
import { applicableMemory } from "../core/audit";
import { memoryTimeline, type MemoryPolicy } from "../core/memory";
import type { AgentDraft, Matter } from "../core/types";
import { runAgent, variantById } from "../agent/agent";
import { runRulesAgent } from "../agent/rules";
import { MODELS, modelByKey, type ModelSpec } from "../agent/models";
import { anthropicCaller, openRouterCaller, type ModelCaller, type ModelRequest, type ModelResponse } from "../agent/providers";

export interface RunConfig {
  id: string;
  experiment: "baseline" | "context" | "tool" | "models" | "loop";
  variant: string;
  model: string;
  policy: MemoryPolicy;
  repeat: number;
}

export interface RunFile {
  config: RunConfig;
  startedAt: string;
  finishedAt: string;
  drafts: AgentDraft[];
  errors: { matterId: string; error: string }[];
}

const ROOT = process.cwd();
const RUNS = join(ROOT, "results", "runs");
const CACHE = join(ROOT, ".cache", "llm");

function readKey(env: string, file: string): string | undefined {
  if (process.env[env]) return process.env[env]!.trim();
  const p = join(homedir(), ".config", file, "key");
  return existsSync(p) ? readFileSync(p, "utf8").trim() : undefined;
}

export function availableProvider(): { provider: "openrouter" | "anthropic"; key: string } | null {
  const or = readKey("OPENROUTER_API_KEY", "openrouter");
  if (or) return { provider: "openrouter", key: or };
  const an = readKey("ANTHROPIC_API_KEY", "anthropic");
  if (an) return { provider: "anthropic", key: an };
  return null;
}

/** Wrap a caller with an on-disk cache keyed by the request and the repeat number. */
export function cached(caller: ModelCaller, repeat: number): ModelCaller {
  mkdirSync(CACHE, { recursive: true });
  return async (spec: ModelSpec, req: ModelRequest): Promise<ModelResponse> => {
    const key = createHash("sha256").update(JSON.stringify({ id: spec.id, provider: spec.provider, req, repeat })).digest("hex");
    const file = join(CACHE, `${key}.json`);
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as ModelResponse;
    const res = await caller(spec, req);
    writeFileSync(file, JSON.stringify(res));
    return res;
  };
}

function plan(provider: "openrouter" | "anthropic" | null, only: Set<string>, repeats: number): RunConfig[] {
  const out: RunConfig[] = [];
  const add = (c: Omit<RunConfig, "id">) => out.push({ ...c, id: [c.experiment, c.variant, c.model, c.policy, `r${c.repeat}`].join("__") });
  if (only.has("baseline")) for (const policy of ["frozen", "naive", "scoped"] as const) add({ experiment: "baseline", variant: "rules", model: "rules", policy, repeat: 1 });
  if (!provider) return out;
  const main = provider === "openrouter" ? "or-claude-sonnet-5-5" : "claude-sonnet-5-5";
  const reps = Array.from({ length: repeats }, (_, i) => i + 1);
  if (only.has("context")) for (const variant of ["no-memory", "notes", "structured", "structured-audit"]) for (const repeat of reps) add({ experiment: "context", variant, model: main, policy: "scoped", repeat });
  if (only.has("tool")) for (const repeat of reps) add({ experiment: "tool", variant: "rewrite-audit", model: main, policy: "scoped", repeat });
  if (only.has("loop")) for (const policy of ["frozen", "naive"] as const) for (const repeat of reps) add({ experiment: "loop", variant: "structured-audit", model: main, policy, repeat });
  if (only.has("models")) {
    const keys = MODELS.filter((m) => m.provider === provider && m.key !== main).map((m) => m.key);
    for (const model of keys) add({ experiment: "models", variant: "structured-audit", model, policy: "scoped", repeat: 1 });
  }
  return out;
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

export async function runOne(cfg: RunConfig, caller: ModelCaller | null, concurrency = 4): Promise<RunFile> {
  const startedAt = new Date().toISOString();
  const drafts: AgentDraft[] = [];
  const errors: { matterId: string; error: string }[] = [];
  const jobs: { matter: Matter; memory: ReturnType<typeof applicableMemory> }[] = [];
  for (const client of CLIENTS) {
    const timeline = memoryTimeline(client, MATTERS, cfg.policy);
    for (const matter of MATTERS.filter((m) => m.client === client.id)) {
      jobs.push({ matter, memory: applicableMemory(timeline.get(matter.id)!, matter.client, matter.documentType, matter.id) });
    }
  }
  await pool(jobs, concurrency, async ({ matter, memory }) => {
    try {
      if (cfg.model === "rules") {
        drafts.push(runRulesAgent(matter.id, matter.original, memory));
        return;
      }
      const client = CLIENTS.find((c) => c.id === matter.client)!;
      const draft = await runAgent(
        { matterId: matter.id, client, documentType: matter.documentType, counterparty: matter.counterparty, title: matter.title, request: matter.request, clauses: matter.original, memory },
        variantById(cfg.variant),
        modelByKey(cfg.model),
        cached(caller!, cfg.repeat),
      );
      drafts.push(draft);
      process.stdout.write(".");
    } catch (err) {
      errors.push({ matterId: matter.id, error: (err as Error).message });
      process.stdout.write("x");
    }
  });
  const order = new Map(MATTERS.map((m, i) => [m.id, i]));
  drafts.sort((a, b) => order.get(a.matterId)! - order.get(b.matterId)!);
  return { config: cfg, startedAt, finishedAt: new Date().toISOString(), drafts, errors };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
  };
  const only = new Set((arg("only") ?? "baseline,context,tool,loop,models").split(","));
  const repeats = Number(arg("repeats") ?? 2);
  const force = args.includes("--force");
  const prov = availableProvider();
  const configs = plan(prov?.provider ?? null, only, repeats);
  if (!prov && [...only].some((x) => x !== "baseline")) console.log("No API key found; running the rules baseline only.");
  const caller = prov ? (prov.provider === "openrouter" ? openRouterCaller(prov.key) : anthropicCaller(prov.key)) : null;
  mkdirSync(RUNS, { recursive: true });
  let spent = 0;
  for (const cfg of configs) {
    const file = join(RUNS, `${cfg.id}.json`);
    if (existsSync(file) && !force) {
      const prev = JSON.parse(readFileSync(file, "utf8")) as RunFile;
      if (prev.errors.length === 0) {
        console.log(`skip ${cfg.id} (done)`);
        continue;
      }
    }
    process.stdout.write(`run  ${cfg.id} `);
    const res = await runOne(cfg, caller);
    const cost = res.drafts.reduce((n, d) => n + d.usage.costUsd, 0);
    spent += cost;
    writeFileSync(file, JSON.stringify(res, null, 1));
    console.log(` ${res.drafts.length} drafts, ${res.errors.length} errors, $${cost.toFixed(3)}`);
    for (const e of res.errors) console.log(`     ${e.matterId}: ${e.error}`);
  }
  console.log(`done, $${spent.toFixed(2)} this session (cached calls cost nothing)`);
}

if (process.argv[1] && /run-experiments/.test(process.argv[1])) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
