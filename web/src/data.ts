import { useEffect, useState } from "react";
import { CLIENTS, MATTERS } from "../../src/data/dataset";
import type { RunFile, RunSummary, SummaryFile } from "../../src/core/results";
import { MODELS } from "../../src/agent/models";
import { VARIANTS } from "../../src/agent/agent";

export { CLIENTS, MATTERS };

const BASE = import.meta.env.BASE_URL;

let summaryPromise: Promise<SummaryFile> | null = null;
export function loadSummary(): Promise<SummaryFile> {
  summaryPromise ??= fetch(`${BASE}data/summary.json`).then((r) => {
    if (!r.ok) throw new Error(`summary.json: HTTP ${r.status}`);
    return r.json() as Promise<SummaryFile>;
  });
  return summaryPromise;
}

const runs = new Map<string, Promise<RunFile>>();
export function loadRun(id: string): Promise<RunFile> {
  if (!runs.has(id)) {
    runs.set(
      id,
      fetch(`${BASE}data/runs/${id}.json`).then((r) => {
        if (!r.ok) throw new Error(`run ${id}: HTTP ${r.status}`);
        return r.json() as Promise<RunFile>;
      }),
    );
  }
  return runs.get(id)!;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: Error; loading: boolean } {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => live && setState({ data, loading: false }),
      (error: Error) => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function modelLabel(key: string): string {
  if (key === "rules") return "Rules only (no model)";
  return MODELS.find((m) => m.key === key)?.label ?? key;
}

export function modelVendor(key: string): string {
  if (key === "rules") return "none";
  return MODELS.find((m) => m.key === key)?.vendor ?? "";
}

export function variantLabel(id: string): string {
  if (id === "rules") return "Clause templates from memory";
  return VARIANTS.find((v) => v.id === id)?.label ?? id;
}

export const POLICY_LABEL: Record<string, string> = {
  frozen: "Frozen memory",
  naive: "Learns every lawyer edit",
  scoped: "Learns with the lawyer's scope",
};

export function runLabel(s: Pick<RunSummary, "model" | "variant" | "policy" | "repeat">, withRepeat = false): string {
  const base =
    s.model === "rules"
      ? `Rules baseline, ${POLICY_LABEL[s.policy].toLowerCase()}`
      : `${modelLabel(s.model)}, ${variantLabel(s.variant).toLowerCase()}, ${POLICY_LABEL[s.policy].toLowerCase()}`;
  return withRepeat && s.repeat > 1 ? `${base} (repeat ${s.repeat})` : base;
}

/** The run the workbench opens by default: the main model's full harness, else the rules baseline. */
export function defaultRun(summary: SummaryFile): RunSummary | undefined {
  const llm = summary.runs.filter((r) => r.model !== "rules" && r.policy === "scoped" && r.variant === "structured-audit" && r.repeat === 1);
  const main = llm.find((r) => /sonnet/.test(r.model)) ?? llm[0];
  return main ?? summary.runs.find((r) => r.model === "rules" && r.policy === "scoped");
}

export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;
export const usd = (x: number) => (x > 0 && x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
export const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function matterById(id: string) {
  return MATTERS.find((m) => m.id === id);
}

export function clientById(id: string) {
  return CLIENTS.find((c) => c.id === id)!;
}

export const CLIENT_CONTACT: Record<string, { name: string; initials: string; color: string }> = {
  northstar: { name: "Alex Chen, Northstar", initials: "AC", color: "#2f6f5e" },
  halden: { name: "Ines Duarte, Halden Bio", initials: "ID", color: "#7a4fb3" },
  quarry: { name: "Sam Whitlock, Quarry Robotics", initials: "SW", color: "#b4561c" },
};
