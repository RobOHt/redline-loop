import { useMemo, useState } from "react";
import { CLIENTS, MATTERS, CLIENT_CONTACT, clientById, defaultRun, loadRun, loadSummary, matterById, pct, runLabel, useAsync, usd, secs } from "../data";
import { href, queryParam } from "../router";
import { useChoices } from "../state";
import { DocumentView, type MarginNote } from "../components/Redline";
import { AuditList, MemoryCard, SignalCard, TestsList } from "../components/Panels";
import { downloadAgentDraft, downloadLawyerFinal } from "../docx";
import { applicableMemory, effectiveMemory, markupAudit } from "../../../src/core/audit";
import { compareMatter } from "../../../src/core/compare";
import { describeAssertion } from "../../../src/core/features";
import { learnFromMatter, memoryTimeline } from "../../../src/core/memory";
import type { ClauseOutcome, MemoryItem } from "../../../src/core/types";

type View = "agent" | "lawyer" | "diff";
type Tab = "review" | "audit" | "tests" | "memory";

export function Workbench({ matterId }: { matterId?: string }) {
  const matter = (matterId && matterById(matterId)) || MATTERS.find((m) => m.id === "northstar-3-kestrel")!;
  const client = clientById(matter.client);
  const summary = useAsync(loadSummary, []);
  const runParam = queryParam("run");
  const runSummary = summary.data ? summary.data.runs.find((r) => r.id === runParam) ?? defaultRun(summary.data) : undefined;
  const run = useAsync(() => (runSummary ? loadRun(runSummary.id) : Promise.resolve(undefined)), [runSummary?.id]);
  const [view, setView] = useState<View>("agent");
  const [tab, setTab] = useState<Tab>("review");
  const { choices, choose, reset } = useChoices();

  const policy = runSummary?.policy ?? "scoped";
  const timeline = useMemo(() => memoryTimeline(client, MATTERS, policy), [client, policy]);
  const memoryBefore = timeline.get(matter.id) ?? client.seedMemory;
  const applicable = applicableMemory(memoryBefore, matter.client, matter.documentType, matter.id);
  const draft = run.data?.drafts.find((d) => d.matterId === matter.id);
  const cmp = useMemo(() => (draft ? compareMatter(matter, draft, memoryBefore) : null), [draft, matter, memoryBefore]);
  const findingsAfter = draft ? markupAudit(matter.original, draft.clauses, applicable) : [];
  const scopeOf = (d: { id: string; scope: "standing" | "deal" }) => choices[d.id] ?? d.scope;
  const memoryAfter = learnFromMatter(memoryBefore, matter, "scoped", matter.decisions, scopeOf);
  const beforeIds = new Set(memoryBefore.map((m) => m.id));
  const memText = Object.fromEntries(memoryBefore.map((m) => [m.id, m.text]));
  const cited = new Set(draft?.edits.flatMap((e) => e.memoryRefs) ?? []);
  const matterIndex = MATTERS.filter((m) => m.client === matter.client).findIndex((m) => m.id === matter.id);
  const nextMatter = MATTERS.filter((m) => m.client === matter.client)[matterIndex + 1];

  const agentNotes: Record<string, MarginNote[]> = {};
  for (const e of draft?.edits ?? []) {
    agentNotes[e.clause] = [
      {
        author: "agent",
        title: e.memoryRefs.length ? `From ${e.memoryRefs.join(", ")}` : "Agent's own judgment",
        body: e.memoryRefs.length ? e.memoryRefs.map((r) => memText[r]).filter(Boolean).join("; ") : e.reason,
      },
    ];
  }
  const lawyerNotes: Record<string, MarginNote[]> = {};
  for (const d of matter.decisions) {
    (lawyerNotes[d.clause] ??= []).push({ author: "lawyer", title: describeAssertion(d.assertion), body: `${d.note}${d.scope === "deal" ? " (this deal only)" : ""}` });
  }
  const outcomes: Record<string, ClauseOutcome> = Object.fromEntries((cmp?.clauses ?? []).map((c) => [c.clause, c.outcome]));
  const decisionNotes: Record<string, MarginNote[]> = {};
  for (const r of cmp?.decisions ?? []) {
    if (r.outcome === "matched") continue;
    (decisionNotes[r.decision.clause] ??= []).push({ author: "lawyer", title: `${r.outcome === "conflict" ? "Different position" : "Missed"}: ${describeAssertion(r.decision.assertion)}`, body: r.decision.note });
  }

  const contact = CLIENT_CONTACT[matter.client];
  const allIndex = MATTERS.findIndex((x) => x.id === matter.id);
  const go = (id: string) => {
    window.location.hash = `${href("matters", id)}${runSummary ? `?run=${encodeURIComponent(runSummary.id)}` : ""}`;
  };
  const signals = cmp?.signals ?? [];
  const m = cmp?.metrics;

  return (
    <div className="page">
      <div className="toolbar">
        <div className="grow">
          <div className="kicker">
            {client.name} · matter {matterIndex + 1} of 4 · {matter.documentType}
          </div>
          <h1 style={{ fontSize: 26 }}>{matter.title}</h1>
        </div>
        <div className="btn-row" style={{ alignItems: "end" }}>
          <label className="field">
            Matter
            <select value={matter.id} onChange={(e) => go(e.target.value)}>
              {CLIENTS.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  {MATTERS.filter((x) => x.client === c.id).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="pager">
            <button className="btn" onClick={() => go(MATTERS[(allIndex + MATTERS.length - 1) % MATTERS.length].id)} aria-label="Previous matter">
              ←
            </button>
            <button className="btn" onClick={() => go(MATTERS[(allIndex + 1) % MATTERS.length].id)} aria-label="Next matter">
              →
            </button>
          </span>
          {summary.data && (
            <label className="field" style={{ minWidth: 280 }}>
              Agent run
              <select
                value={runSummary?.id ?? ""}
                onChange={(e) => {
                  window.location.hash = `${href("matters", matter.id)}?run=${encodeURIComponent(e.target.value)}`;
                }}
              >
                {summary.data.runs
                  .filter((r) => r.repeat === 1)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {runLabel(r)}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <div className="card slack">
          <div className="avatar" style={{ background: contact.color }}>
            {contact.initials}
          </div>
          <div>
            <div className="who">
              {contact.name}
              <span className="when">Slack · {matter.date}</span>
            </div>
            <div>{matter.request}</div>
            <div className="attachment">📄 {matter.title}.docx</div>
          </div>
        </div>
        <div className="card slack">
          <div className="avatar" style={{ background: "#9d174d" }}>
            {matter.lawyer
              .split(" ")
              .map((x) => x[0])
              .join("")}
          </div>
          <div>
            <div className="who">
              {matter.lawyer}
              <span className="when">reviewing lawyer</span>
            </div>
            {matter.lawyerChat ? (
              <div>
                Typed during review: <i>"{matter.lawyerChat}"</i>
              </div>
            ) : (
              <div className="muted">Reviewed the draft and sent the final without a chat instruction. Every change in the final is still a decision the loop can learn from.</div>
            )}
          </div>
        </div>
      </div>

      <div className="bench">

        <div>
          {m && (
            <div className="metric-strip" style={{ marginBottom: 12 }}>
              <div className="m" title="Lawyer decisions the draft already got right">
                <div className="v">
                  {m.matched}/{m.decisions}
                </div>
                <div className="l">lawyer decisions matched</div>
              </div>
              <div className="m" title="Of the terms the agent changed, the share the lawyer agreed with">
                <div className="v">{pct(m.precision)}</div>
                <div className="l">precision of its changes</div>
              </div>
              <div className="m" title="Share of the lawyer's decisions the draft already reflects">
                <div className="v">{pct(m.recall)}</div>
                <div className="l">recall of decisions</div>
              </div>
              <div className="m" title="Words the lawyer still had to insert or delete in the agent's draft">
                <div className="v">{m.lawyerEditWords}</div>
                <div className="l">words the lawyer still changed</div>
              </div>
            </div>
          )}
          <div className="toolbar">
            <div className="seg" role="tablist" aria-label="Document view">
              <button className={view === "agent" ? "active" : ""} onClick={() => setView("agent")} disabled={!draft}>
                Agent draft
              </button>
              <button className={view === "lawyer" ? "active" : ""} onClick={() => setView("lawyer")}>
                Lawyer final
              </button>
              <button className={view === "diff" ? "active" : ""} onClick={() => setView("diff")} disabled={!draft}>
                What the lawyer changed
              </button>
            </div>
            <div className="grow" />
            <div className="btn-row">
              {draft && (
                <button className="btn btn-sm" onClick={() => downloadAgentDraft(matter, draft, memText)}>
                  Agent draft .docx
                </button>
              )}
              <button className="btn btn-sm" onClick={() => downloadLawyerFinal(matter)}>
                Lawyer final .docx
              </button>
            </div>
          </div>
          <div className="legend" style={{ marginBottom: 10 }}>
            <span>
              <span className="swatch" style={{ background: "var(--agent)" }} />
              Agent's tracked changes
            </span>
            <span>
              <span className="swatch" style={{ background: "var(--lawyer)" }} />
              Lawyer's tracked changes
            </span>
            {draft && runSummary && (
              <span className="muted">
                {runLabel(runSummary)}
                {draft.usage.calls ? ` · ${draft.usage.calls} call${draft.usage.calls === 1 ? "" : "s"}, ${usd(draft.usage.costUsd)}, ${secs(draft.usage.latencyMs)}` : ""}
              </span>
            )}
          </div>
          {run.loading && <div className="card card-pad">Loading the agent's draft…</div>}
          {view === "agent" && draft && (
            <DocumentView title={matter.title} subtitle={`${matter.counterparty} paper · agent's redline before lawyer review`} base={matter.original} revised={draft.clauses} author="agent" notes={agentNotes} findings={findingsAfter} />
          )}
          {(view === "lawyer" || (!draft && !run.loading)) && (
            <DocumentView title={matter.title} subtitle={`${matter.counterparty} paper · final sent by ${matter.lawyer}`} base={matter.original} revised={matter.lawyerFinal} author="lawyer" notes={lawyerNotes} />
          )}
          {view === "diff" && draft && (
            <DocumentView title={matter.title} subtitle={`What ${matter.lawyer} changed in the agent's draft`} base={draft.clauses} revised={matter.lawyerFinal} author="lawyer" notes={decisionNotes} outcomes={outcomes} />
          )}
          {draft?.summary && view === "agent" && (
            <div className="card card-pad" style={{ marginTop: 12 }}>
              <h3>Agent's note to the client</h3>
              <p style={{ margin: "6px 0 0" }}>{draft.summary}</p>
              {draft.questions.length > 0 && (
                <ul className="small" style={{ margin: "8px 0 0" }}>
                  {draft.questions.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <aside className="card right" aria-label="Review panel">
          <div className="tabs" role="tablist">
            <button className={tab === "review" ? "active" : ""} onClick={() => setTab("review")}>
              Signals<span className="count">{signals.length}</span>
            </button>
            <button className={tab === "audit" ? "active" : ""} onClick={() => setTab("audit")}>
              Markup audit
            </button>
            <button className={tab === "tests" ? "active" : ""} onClick={() => setTab("tests")}>
              Tests<span className="count">{cmp?.tests.length ?? 0}</span>
            </button>
            <button className={tab === "memory" ? "active" : ""} onClick={() => setTab("memory")}>
              Memory
            </button>
          </div>
          <div className="panel-body">
            {tab === "review" && (
              <>
                <div className="small muted">
                  Each difference between the agent's draft and {matter.lawyer}'s final, traced to the memory item behind it. Answer the questions to see how memory changes for the next {client.name} matter.
                </div>
                {!cmp && <div className="empty">No agent draft in this run.</div>}
                {cmp && signals.length === 0 && <div className="empty">The draft matched every decision. Nothing to learn here except confidence.</div>}
                {signals.map((s) => (
                  <SignalCard
                    key={s.id}
                    s={s}
                    proposal={cmp?.proposals.find((p) => p.signalId === s.id)}
                    result={cmp?.decisions.find((r) => r.decision.id === s.decisionId)}
                    choice={s.decisionId ? choices[s.decisionId] : undefined}
                    goldScope={s.decisionId ? matter.decisions.find((d) => d.id === s.decisionId)?.scope : undefined}
                    onChoose={s.decisionId ? (c) => choose(s.decisionId!, c) : undefined}
                  />
                ))}
                {Object.keys(choices).length > 0 && (
                  <button className="btn btn-sm" onClick={reset} style={{ justifySelf: "start" }}>
                    Reset my answers
                  </button>
                )}
              </>
            )}
            {tab === "audit" && (
              <>
                <h3>Before the fix pass</h3>
                {draft?.auditBeforeFix ? (
                  <AuditList findings={draft.auditBeforeFix} empty="The first draft passed the audit, so no fix pass ran." />
                ) : (
                  <div className="empty">This run has no fix pass; the audit below runs on the delivered draft.</div>
                )}
                <h3>On the delivered draft</h3>
                <AuditList findings={findingsAfter} empty="Every applicable memory item holds and no drafting check fired." />
              </>
            )}
            {tab === "tests" && cmp && draft && <TestsList tests={cmp.tests} draft={draft.clauses} />}
            {tab === "memory" && (
              <>
                <h3>What the agent saw</h3>
                <div className="small muted">
                  {client.name}'s memory before this matter, under the run's policy ({policy}). Items for other document types are hidden.
                </div>
                {effectiveMemory(applicable).map((mi) => (
                  <MemoryCard key={mi.id} m={mi} cited={cited.has(mi.id)} />
                ))}
                <h3 style={{ marginTop: 8 }}>After learning from this final</h3>
                <div className="small muted">Standing decisions update memory and deal only decisions become exceptions for this matter. Your answers on the Signals tab change this list.</div>
                <MemoryDelta before={memoryBefore} after={memoryAfter} beforeIds={beforeIds} />
                {nextMatter && (
                  <a className="btn btn-sm" href={`${href("matters", nextMatter.id)}${runSummary ? `?run=${encodeURIComponent(runSummary.id)}` : ""}`} style={{ justifySelf: "start" }}>
                    Next {client.name} matter: {nextMatter.title} →
                  </a>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function MemoryDelta({ before, after, beforeIds }: { before: MemoryItem[]; after: MemoryItem[]; beforeIds: Set<string> }) {
  const added = after.filter((m) => !beforeIds.has(m.id));
  const superseded = after.filter((m) => m.status === "superseded" && before.find((b) => b.id === m.id)?.status === "active");
  if (added.length === 0 && superseded.length === 0) return <div className="empty">No change: every decision was already in memory.</div>;
  return (
    <>
      {added.map((m) => (
        <MemoryCard key={m.id} m={m} isNew />
      ))}
      {superseded.map((m) => (
        <MemoryCard key={m.id} m={m} />
      ))}
    </>
  );
}
