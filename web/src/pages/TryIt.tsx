import { useMemo, useState } from "react";
import { CLIENTS, MATTERS, clientById, defaultRun, loadRun, loadSummary, pct, useAsync, usd, secs } from "../data";
import { AGENT_AUTHOR, downloadAgentDraft } from "../docx";
import { DocumentView, OutcomePill } from "../components/Redline";
import { AuditList, SignalCard, TestsList } from "../components/Panels";
import { clauseViews, parseDocx, type ParsedDocx } from "../../../src/core/docx/read";
import { applicableMemory, markupAudit } from "../../../src/core/audit";
import { compareMatter, deriveDecisions } from "../../../src/core/compare";
import { describeAssertion } from "../../../src/core/features";
import { memoryTimeline } from "../../../src/core/memory";
import { MODELS, modelByKey } from "../../../src/agent/models";
import { VARIANTS, runAgent, variantById } from "../../../src/agent/agent";
import { anthropicCaller, openRouterCaller } from "../../../src/agent/providers";
import type { AgentDraft, AgentEdit, Matter, MatterComparison } from "../../../src/core/types";

function memoryFor(m: Matter) {
  const t = memoryTimeline(clientById(m.client), MATTERS, "scoped");
  return t.get(m.id)!;
}

function MatterSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {CLIENTS.map((c) => (
        <optgroup key={c.id} label={c.name}>
          {MATTERS.filter((m) => m.client === c.id).map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function ComparisonView({ cmp, draftClauses }: { cmp: MatterComparison; draftClauses: AgentDraft["clauses"] }) {
  const changed = cmp.clauses.filter((c) => c.outcome !== "untouched");
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card card-pad" style={{ display: "grid", gap: 10 }}>
        <h3>Clause by clause</h3>
        {changed.length === 0 && <div className="empty">No clause changed.</div>}
        <table className="data">
          <tbody>
            {changed.map((c) => (
              <tr key={c.clause}>
                <td className="mono">§{c.clause}</td>
                <td>{c.heading}</td>
                <td>
                  <OutcomePill outcome={c.outcome} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Decisions read from the final</h3>
        {cmp.decisions.map((r) => (
          <div key={r.decision.id} className="finding">
            <span className={`icon ${r.outcome === "matched" ? "good" : "bad"}`} aria-hidden>
              {r.outcome === "matched" ? "✓" : "✗"}
            </span>
            <div>
              <span className="mono">§{r.decision.clause}</span> {describeAssertion(r.decision.assertion)} <span className="small muted">({r.outcome === "matched" ? "the agent already had it" : r.outcome === "conflict" ? "the agent took a different position" : "the agent missed it"})</span>
            </div>
          </div>
        ))}
        <h3>Regression tests</h3>
        <TestsList tests={cmp.tests} draft={draftClauses} />
      </div>
      <div className="card card-pad" style={{ display: "grid", gap: 10 }}>
        <h3>Signals</h3>
        {cmp.signals.length === 0 && <div className="empty">No differences that need a decision.</div>}
        {cmp.signals.map((s) => (
          <SignalCard key={s.id} s={s} proposal={cmp.proposals.find((p) => p.signalId === s.id)} result={cmp.decisions.find((r) => r.decision.id === s.decisionId)} />
        ))}
      </div>
    </div>
  );
}

function RoundTrip() {
  const summary = useAsync(loadSummary, []);
  const runSummary = summary.data ? defaultRun(summary.data) : undefined;
  const run = useAsync(() => (runSummary ? loadRun(runSummary.id) : Promise.resolve(undefined)), [runSummary?.id]);
  const [matterId, setMatterId] = useState("northstar-3-kestrel");
  const [parsed, setParsed] = useState<{ name: string; doc: ParsedDocx } | null>(null);
  const [agentAuthor, setAgentAuthor] = useState<string>(AGENT_AUTHOR);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const matter = MATTERS.find((m) => m.id === matterId)!;
  const draft = run.data?.drafts.find((d) => d.matterId === matterId);
  const memory = memoryFor(matter);
  const memText = Object.fromEntries(memory.map((m) => [m.id, m.text]));

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const doc = await parseDocx(await f.arrayBuffer());
      setParsed({ name: f.name, doc });
      setAgentAuthor(doc.authors.find((a) => /agent/i.test(a)) ?? doc.authors[0] ?? AGENT_AUTHOR);
    } catch (e) {
      setParsed(null);
      setError((e as Error).message);
    }
  };

  const analysis = useMemo(() => {
    if (!parsed) return null;
    const views = clauseViews(parsed.doc, (a) => a === agentAuthor);
    const sameMatter = views.original.length === matter.original.length && views.original.every((c, i) => c.id === matter.original[i].id);
    const lawyers = parsed.doc.authors.filter((a) => a !== agentAuthor);
    const decisions = deriveDecisions(views.original, views.final);
    const synthetic: Matter = {
      ...matter,
      id: sameMatter ? matter.id : "upload",
      title: sameMatter ? matter.title : views.title || parsed.name,
      original: views.original,
      lawyerFinal: views.final,
      decisions,
      lawyer: lawyers[0] ?? "the reviewer",
    };
    const edits: AgentEdit[] = views.agent
      .filter((c, i) => c.text !== views.original[i]?.text)
      .map((c) => ({ clause: c.id, newText: c.text, reason: "", memoryRefs: [] }));
    const cmp = compareMatter(synthetic, { clauses: views.agent, edits }, sameMatter ? memory : []);
    return { views, sameMatter, lawyers, cmp, decisions };
  }, [parsed, agentAuthor, matter, memory]);

  return (
    <section className="section">
      <h2>1 · Edit the agent's draft in Word, then upload it</h2>
      <p className="muted">
        This is the loop with you as the lawyer. Download the agent's redline, open it in Word or Google Docs with Track Changes on, accept, reject or rewrite anything you like (try changing a cap or a notice period), save, and drop the file
        below. The reader separates the agent's revisions from yours, reads the decisions in your final, and shows the signals they produce. Nothing leaves your browser.
      </p>
      <div className="card card-pad" style={{ display: "grid", gap: 12 }}>
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <label className="field">
            Matter
            <MatterSelect value={matterId} onChange={setMatterId} />
          </label>
          <div style={{ alignSelf: "end" }}>
            <button className="btn btn-primary" disabled={!draft} onClick={() => draft && downloadAgentDraft(matter, draft, memText)}>
              Download the agent's draft (.docx)
            </button>
          </div>
        </div>
        <div
          className={`dropzone${over ? " over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onFile(e.dataTransfer.files[0]);
          }}
        >
          <div>Drop your edited .docx here, or</div>
          <label className="btn btn-sm" style={{ marginTop: 8 }}>
            choose a file
            <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="visually-hidden" data-testid="docx-input" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {parsed && <div className="small muted" style={{ marginTop: 8 }}>Read {parsed.name}: {parsed.doc.paragraphs.length} paragraphs, revisions by {parsed.doc.authors.join(", ") || "nobody"}.</div>}
          {error && (
            <div className="small" style={{ color: "var(--bad)", marginTop: 8 }}>
              {error}
            </div>
          )}
        </div>
        {parsed && parsed.doc.authors.length > 1 && (
          <label className="field" style={{ maxWidth: 360 }}>
            Which author is the agent?
            <select value={agentAuthor} onChange={(e) => setAgentAuthor(e.target.value)}>
              {parsed.doc.authors.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {analysis && (
        <div style={{ marginTop: 14, display: "grid", gap: 14 }}>
          <div className="callout">
            {analysis.sameMatter ? (
              <>
                Matched to <b>{matter.title}</b>. Your final contains {analysis.decisions.length} decision{analysis.decisions.length === 1 ? "" : "s"} against the counterparty's paper; the agent's draft matches{" "}
                {analysis.cmp.metrics.matched} ({pct(analysis.cmp.metrics.recall)}). You changed {analysis.cmp.metrics.lawyerEditWords} words of the agent's draft.
              </>
            ) : (
              <>This file is not one of the demo matters, so it is compared without client memory. Decisions are read from the difference between the original and the final.</>
            )}
          </div>
          <DocumentView title={analysis.views.title || "Uploaded document"} subtitle={`What ${analysis.lawyers.join(", ") || "the reviewer"} changed in the agent's draft`} base={analysis.views.agent} revised={analysis.views.final} author="lawyer" outcomes={Object.fromEntries(analysis.cmp.clauses.map((c) => [c.clause, c.outcome]))} />
          <ComparisonView cmp={analysis.cmp} draftClauses={analysis.views.agent} />
        </div>
      )}
    </section>
  );
}

function LiveRun() {
  const [provider, setProvider] = useState<"anthropic" | "openrouter">("anthropic");
  const [key, setKey] = useState("");
  const models = MODELS.filter((m) => m.provider === provider);
  const [modelKey, setModelKey] = useState("claude-sonnet-5-5");
  const [variant, setVariant] = useState("structured-audit");
  const [matterId, setMatterId] = useState("northstar-3-kestrel");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentDraft | null>(null);
  const matter = MATTERS.find((m) => m.id === matterId)!;
  const memory = memoryFor(matter);
  const applicable = applicableMemory(memory, matter.client, matter.documentType, matter.id);
  const model = models.find((m) => m.key === modelKey) ?? models[0];

  const run = async () => {
    setError(null);
    setDraft(null);
    setStatus("Starting");
    try {
      const caller = provider === "anthropic" ? anthropicCaller(key.trim(), { browser: true }) : openRouterCaller(key.trim(), { referer: window.location.origin });
      const client = clientById(matter.client);
      const d = await runAgent(
        { matterId: matter.id, client, documentType: matter.documentType, counterparty: matter.counterparty, title: matter.title, request: matter.request, clauses: matter.original, memory: applicable },
        variantById(variant),
        modelByKey(model.key),
        caller,
        { onProgress: setStatus },
      );
      setDraft(d);
      setStatus(null);
    } catch (e) {
      setStatus(null);
      const msg = (e as Error).message;
      const hint = /401|invalid x-api-key|authentication/i.test(msg)
        ? "The provider rejected the key. Check that it is a valid key for the provider selected."
        : /429|rate/i.test(msg)
          ? "The provider is rate limiting this key. Wait a minute and try again."
          : /fetch|network/i.test(msg)
            ? "The request did not reach the provider. Check your connection or try the other provider."
            : null;
      setError(hint ? `${hint} (${msg})` : msg);
    }
  };

  const cmp = draft ? compareMatter(matter, draft, memory) : null;
  return (
    <section className="section">
      <h2>2 · Run the agent live with your own key</h2>
      <p className="muted">
        Runs the same harness the experiments use, in your browser, against any of the twelve matters, then scores the draft against the lawyer's final. Your key goes straight from this page to the provider you pick and is never stored.
        A run costs a few cents with Claude Sonnet 5.5.
      </p>
      <div className="card card-pad" style={{ display: "grid", gap: 12 }}>
        <div className="toolbar" style={{ marginBottom: 0, alignItems: "end" }}>
          <label className="field">
            Provider
            <select
              value={provider}
              onChange={(e) => {
                const p = e.target.value as "anthropic" | "openrouter";
                setProvider(p);
                setModelKey(p === "anthropic" ? "claude-sonnet-5-5" : "or-claude-sonnet-5-5");
              }}
            >
              <option value="anthropic">Anthropic</option>
              <option value="openrouter">OpenRouter</option>
            </select>
          </label>
          <label className="field" style={{ flex: 1, minWidth: 240 }}>
            API key
            <input type="password" autoComplete="off" spellCheck={false} placeholder={provider === "anthropic" ? "sk-ant-..." : "sk-or-..."} value={key} onChange={(e) => setKey(e.target.value)} />
          </label>
          <label className="field">
            Model
            <select value={model.key} onChange={(e) => setModelKey(e.target.value)}>
              {models.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Harness
            <select value={variant} onChange={(e) => setVariant(e.target.value)}>
              {VARIANTS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Matter
            <MatterSelect value={matterId} onChange={setMatterId} />
          </label>
          <button className="btn btn-primary" disabled={!key.trim() || Boolean(status)} onClick={run}>
            {status ? <span className="spinner" aria-hidden /> : null}
            {status ? status : "Run the agent"}
          </button>
        </div>
        {error && <div style={{ color: "var(--bad)" }}>{error}</div>}
      </div>
      {draft && cmp && (
        <div style={{ marginTop: 14, display: "grid", gap: 14 }}>
          <div className="callout">
            {model.label} matched {cmp.metrics.matched} of {cmp.metrics.decisions} lawyer decisions (precision {pct(cmp.metrics.precision)}, recall {pct(cmp.metrics.recall)}); the lawyer would still change {cmp.metrics.lawyerEditWords} words.{" "}
            {draft.usage.calls} call{draft.usage.calls === 1 ? "" : "s"}, {usd(draft.usage.costUsd)}, {secs(draft.usage.latencyMs)}.
            {draft.rejectedEdits.length > 0 && ` ${draft.rejectedEdits.length} edit${draft.rejectedEdits.length === 1 ? " was" : "s were"} rejected by the harness.`}
          </div>
          <DocumentView
            title={matter.title}
            subtitle="Live draft"
            base={matter.original}
            revised={draft.clauses}
            author="agent"
            notes={Object.fromEntries(draft.edits.map((e) => [e.clause, [{ author: "agent" as const, title: e.memoryRefs.length ? `From ${e.memoryRefs.join(", ")}` : "Agent's own judgment", body: e.reason }]]))}
            findings={markupAudit(matter.original, draft.clauses, applicable)}
          />
          {draft.auditBeforeFix && (
            <div className="card card-pad" style={{ display: "grid", gap: 8 }}>
              <h3>Markup audit before the fix pass</h3>
              <AuditList findings={draft.auditBeforeFix} empty="The first draft passed, so no fix pass ran." />
            </div>
          )}
          <ComparisonView cmp={cmp} draftClauses={draft.clauses} />
        </div>
      )}
    </section>
  );
}

export function TryIt() {
  return (
    <div className="page">
      <div className="kicker">Try it</div>
      <h1>Be the lawyer, or run the agent yourself</h1>
      <p className="lede">Both tools run entirely in your browser on the same code as the experiments.</p>
      <RoundTrip />
      <LiveRun />
    </div>
  );
}
