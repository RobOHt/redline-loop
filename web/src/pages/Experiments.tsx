import { useState } from "react";
import { loadSummary, modelLabel, modelVendor, pct, POLICY_LABEL, secs, usd, useAsync, variantLabel } from "../data";
import { href } from "../router";
import { BarChart, Legend, LineChart, Scatter } from "../components/Charts";
import { f1ByPosition, groupRuns, type Group } from "../aggregate";
import type { RunSummary } from "../../../src/core/results";

const POLICY_COLOR: Record<string, string> = { frozen: "var(--series-1)", naive: "var(--series-2)", scoped: "var(--series-3)" };
const POSITIONS = ["1st matter", "2nd matter", "3rd matter", "4th matter"];

function openRun(id: string, matter = "northstar-3-kestrel") {
  window.location.hash = `${href("matters", matter)}?run=${encodeURIComponent(id)}`;
}

function GroupTable({ groups, columns }: { groups: Group[]; columns: ("model" | "variant" | "policy")[] }) {
  const best = Math.max(...groups.map((g) => g.f1));
  return (
    <div className="table-wrap card">
      <table className="data">
        <thead>
          <tr>
            {columns.includes("model") && <th>Model</th>}
            {columns.includes("variant") && <th>Harness</th>}
            {columns.includes("policy") && <th>Memory policy</th>}
            <th className="num" title="Harmonic mean of precision and recall over the lawyer's decisions">Decision F1</th>
            <th className="num">Precision</th>
            <th className="num">Recall</th>
            <th className="num" title="Words the lawyer still inserted or deleted in the agent's draft, per matter">Words left to fix</th>
            <th className="num" title="Applicable memory items the delivered draft satisfies">Memory held</th>
            <th className="num">Cost / matter</th>
            <th className="num">Time / matter</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key} className={`click${g.f1 === best ? " best" : ""}`} onClick={() => openRun(g.runs[0].id)} title="Open this run in the workbench">
              {columns.includes("model") && (
                <td>
                  {modelLabel(g.model)}
                  <div className="small muted">{modelVendor(g.model)}</div>
                </td>
              )}
              {columns.includes("variant") && <td>{variantLabel(g.variant)}</td>}
              {columns.includes("policy") && <td>{POLICY_LABEL[g.policy]}</td>}
              <td className="num">
                <b>{g.f1.toFixed(3)}</b>
                {g.runs.length > 1 && (
                  <div className="small muted">
                    {g.f1Min.toFixed(2)} to {g.f1Max.toFixed(2)}, n={g.runs.length}
                  </div>
                )}
              </td>
              <td className="num">{pct(g.precision)}</td>
              <td className="num">{pct(g.recall)}</td>
              <td className="num">{g.lawyerEditWords.toFixed(1)}</td>
              <td className="num">{pct(g.compliance)}</td>
              <td className="num">{g.model === "rules" ? "$0" : usd(g.costPerMatter)}</td>
              <td className="num">{g.model === "rules" ? "instant" : secs(g.latencyPerMatter)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LoopSection({ runs }: { runs: RunSummary[] }) {
  const families = [...new Set(runs.filter((r) => r.experiment === "loop" || r.experiment === "baseline" || (r.experiment === "context" && r.variant === "structured-audit")).map((r) => r.model))];
  const llm = families.filter((f) => f !== "rules");
  const [family, setFamily] = useState<string>(llm[0] ?? "rules");
  const pick = (policy: string) =>
    runs.filter((r) => r.model === family && r.policy === policy && (family === "rules" ? r.experiment === "baseline" : r.variant === "structured-audit" && (r.experiment === "loop" || r.experiment === "context")));
  const series = (["frozen", "naive", "scoped"] as const).map((p) => ({ key: p, label: POLICY_LABEL[p], color: POLICY_COLOR[p], values: f1ByPosition(pick(p)) }));
  const groups = groupRuns((["frozen", "naive", "scoped"] as const).flatMap((p) => pick(p)));
  return (
    <section className="section">
      <h2>Does learning from lawyer finals make the next draft better?</h2>
      <p className="muted">
        Each client's four matters run in date order. Frozen memory never learns. Naive memory turns every lawyer edit into a standing rule, so Harbor's net 30 and Lakeshore's three year term leak into later deals. Scoped memory asks the lawyer
        "new standard or this deal only?" and learns accordingly. The first matter is the same for every policy because nothing has been learned yet.
      </p>
      {families.length > 1 && (
        <div className="seg" style={{ marginBottom: 10 }}>
          {families.map((f) => (
            <button key={f} className={family === f ? "active" : ""} onClick={() => setFamily(f)}>
              {modelLabel(f)}
            </button>
          ))}
        </div>
      )}
      <div className="card card-pad">
        <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
        <LineChart series={series} xLabels={POSITIONS} yLabel="Decision F1 against the lawyer's final" />
      </div>
      <div style={{ marginTop: 12 }}>
        <GroupTable groups={groups.sort((a, b) => a.f1 - b.f1)} columns={["policy"]} />
      </div>
    </section>
  );
}

export function Experiments() {
  const summary = useAsync(loadSummary, []);
  if (summary.loading) return <div className="page">Loading results…</div>;
  if (summary.error || !summary.data) return <div className="page">Could not load results: {summary.error?.message}</div>;
  const runs = summary.data.runs;
  const llmRuns = runs.filter((r) => r.model !== "rules");
  const main = llmRuns.find((r) => r.experiment === "context")?.model;
  const harness = groupRuns(runs.filter((r) => (r.experiment === "context" || r.experiment === "tool") && r.model === main));
  const order = ["no-memory", "notes", "structured", "structured-audit", "rewrite-audit"];
  harness.sort((a, b) => order.indexOf(a.variant) - order.indexOf(b.variant));
  const baseline = groupRuns(runs.filter((r) => r.model === "rules" && r.policy === "scoped"));
  const models = groupRuns(runs.filter((r) => r.variant === "structured-audit" && r.policy === "scoped" && r.model !== "rules")).sort((a, b) => b.f1 - a.f1);

  return (
    <div className="page">
      <div className="kicker">Experiments</div>
      <h1>What moves the agent's agreement with the lawyer</h1>
      <p className="lede">
        Every number here is scored against the lawyer's decisions in the final, the same way the workbench scores one matter. Click a row to open that run's drafts. Raw drafts and the scoring code are in the repository, and every model call is
        cached so the report can be re-scored without paying again.
      </p>

      <LoopSection runs={runs} />

      {harness.length > 0 ? (
        <section className="section">
          <h2>Context engineering, harness and tool design</h2>
          <p className="muted">
            Same model, same scoped memory, twelve matters. The variants change only what the agent sees and how it edits: no memory, memory as plain notes, structured memory with ids and provenance that the agent must cite, the
            markup audit's fix pass, and whole clause rewrites in place of find and replace spans. The rules baseline applies memory with clause templates and no model.
          </p>
          <div className="card card-pad">
            <BarChart
              label="Decision F1"
              format={(v) => v.toFixed(3)}
              max={1}
              rows={[...harness.map((g) => ({ label: variantLabel(g.variant), value: g.f1, highlight: g.variant === "structured-audit" })), ...baseline.map((g) => ({ label: "Rules baseline (no model)", value: g.f1, note: "Clause templates driven by memory" }))]}
            />
          </div>
          <div style={{ marginTop: 12 }}>
            <GroupTable groups={[...harness, ...baseline]} columns={["variant"]} />
          </div>
        </section>
      ) : (
        <section className="section">
          <h2>Context engineering, harness and tool design</h2>
          <div className="callout warn">Model runs are not in this build yet. The rules baseline above is scored; the model experiments are added when they finish.</div>
        </section>
      )}

      {models.length > 0 && (
        <section className="section">
          <h2>Model selection</h2>
          <p className="muted">The full harness (structured memory and the audit fix pass) on each model. Cost and time are per matter and include the fix pass when it ran.</p>
          <div className="grid-2">
            <div className="card card-pad">
              <h3 style={{ marginBottom: 6 }}>Decision F1 against cost per matter</h3>
              <Scatter
                points={models.map((g) => ({ label: modelLabel(g.model), x: Math.max(g.costPerMatter, 0.00001), y: g.f1, note: `${secs(g.latencyPerMatter)} per matter` }))}
                xLabel="Cost per matter (log scale)"
                yLabel="Decision F1"
                formatX={(v) => (v < 0.01 ? `$${v.toFixed(v < 0.001 ? 4 : 3)}` : `$${v.toFixed(2)}`)}
                formatY={(v) => v.toFixed(2)}
              />
            </div>
            <div className="card card-pad">
              <h3 style={{ marginBottom: 6 }}>Words the lawyer still had to change</h3>
              <BarChart label="Words per matter" format={(v) => v.toFixed(1)} rows={[...models].sort((a, b) => a.lawyerEditWords - b.lawyerEditWords).map((g) => ({ label: modelLabel(g.model), value: g.lawyerEditWords }))} color="var(--series-1)" />
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <GroupTable groups={models} columns={["model"]} />
          </div>
        </section>
      )}
      <p className="footer">
        Results generated {new Date(summary.data.generatedAt).toLocaleString()}. {runs.length} runs, {runs.reduce((n, r) => n + r.matters.length, 0)} drafts, {usd(runs.reduce((n, r) => n + r.costUsd, 0))} in model calls.
      </p>
    </div>
  );
}
