import type { AuditFinding, Clause, DecisionResult, MemoryItem, MemoryProposal, RegressionTest, Signal } from "../../../src/core/types";
import { describeAssertion, featureLabel, formatValue } from "../../../src/core/features";
import { runTest } from "../../../src/core/compare";

const KIND_LABEL: Record<string, string> = {
  preference: "Preference",
  requirement: "Requirement",
  instruction: "Instruction",
  exception: "Exception",
};

export function provenanceText(m: MemoryItem): string {
  const p = m.provenance;
  return [p.how, p.source, p.clause ? `§${p.clause}` : "", p.by ? `by ${p.by}` : "", p.date].filter(Boolean).join(" · ");
}

export function MemoryCard({ m, cited, isNew, note }: { m: MemoryItem; cited?: boolean; isNew?: boolean; note?: string }) {
  const cls = ["mem", m.status === "superseded" ? "superseded" : "", isNew ? "new" : "", m.kind === "exception" ? "exception" : ""].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <div className="mem-head">
        <span className="id">{m.id}</span>
        <span className="pill pill-neutral">{KIND_LABEL[m.kind]}</span>
        {cited && <span className="pill pill-agent">cited by the draft</span>}
        {isNew && <span className="pill pill-good">new</span>}
        {m.status === "superseded" && <span className="pill pill-neutral">superseded by {m.supersededBy}</span>}
      </div>
      <div className="text">{m.text}</div>
      <div className="prov">{provenanceText(m)}</div>
      {m.kind === "exception" && <div className="prov">Applies to this matter only.</div>}
      {note && <div className="prov">{note}</div>}
    </div>
  );
}

export function AuditList({ findings, empty }: { findings: AuditFinding[]; empty: string }) {
  if (findings.length === 0) {
    return (
      <div className="finding">
        <span className="icon good" aria-hidden>
          ✓
        </span>
        <div>{empty}</div>
      </div>
    );
  }
  return (
    <>
      {findings.map((f) => (
        <div className="finding" key={f.id}>
          <span className={`icon ${f.severity === "error" ? "bad" : "warn"}`} aria-hidden>
            {f.severity === "error" ? "!" : "?"}
          </span>
          <div>
            <span className="pill pill-neutral" style={{ marginRight: 6 }}>
              {f.kind === "memory" ? `Memory ${f.memoryId}` : "Drafting"}
              {f.clause ? ` · §${f.clause}` : ""}
            </span>
            <span className="visually-hidden">{f.severity === "error" ? "Error:" : "Warning:"}</span>
            {f.message}
          </div>
        </div>
      ))}
    </>
  );
}

const SIGNAL_LABEL: Record<Signal["type"], { label: string; cls: string; hint: string }> = {
  override: { label: "Override", cls: "pill-bad", hint: "The lawyer changed a position that came from memory." },
  instruction: { label: "Instruction", cls: "pill-lawyer", hint: "The lawyer explicitly asked to remember something." },
  "new-decision": { label: "New decision", cls: "pill-warn", hint: "The lawyer decided something memory does not cover." },
  "ignored-memory": { label: "Memory not applied", cls: "pill-bad", hint: "Memory already covered this, and the draft did not follow it." },
  unrequested: { label: "Unrequested change", cls: "pill-warn", hint: "The draft changed a term the lawyer kept as drafted." },
};

export type ScopeChoice = "standing" | "deal";

export function SignalCard({
  s,
  proposal,
  result,
  choice,
  onChoose,
  goldScope,
}: {
  s: Signal;
  proposal?: MemoryProposal;
  result?: DecisionResult;
  choice?: ScopeChoice;
  onChoose?: (c: ScopeChoice) => void;
  goldScope?: ScopeChoice;
}) {
  const meta = SIGNAL_LABEL[s.type];
  const feature = s.feature;
  const asksScope = proposal && (proposal.action === "update" || proposal.action === "add");
  return (
    <div className="sig">
      <div className="mem-head">
        <span className={`pill ${meta.cls}`} title={meta.hint}>
          {meta.label}
        </span>
        <span className="small muted">§{s.clause}</span>
        {s.memoryId && <span className="pill pill-neutral">{s.memoryId}</span>}
      </div>
      <div>{s.summary}</div>
      {result && <div className="small" style={{ fontWeight: 600 }}>{describeAssertion(result.decision.assertion)}</div>}
      {!result && feature && <div className="small" style={{ fontWeight: 600 }}>{featureLabel(feature)}</div>}
      {feature && (s.from !== undefined || s.to !== undefined) && (
        <div className="fromto">
          {s.type === "unrequested" ? (
            <>
              draft <span className="from">{formatValue(feature, s.from ?? null)}</span> → lawyer kept <span className="to">{formatValue(feature, s.to ?? null)}</span>
            </>
          ) : (
            <>
              {result && result.agentValue !== null ? (
                <>
                  draft <span className="from">{formatValue(feature, result.agentValue)}</span>{" "}
                </>
              ) : null}
              → lawyer <span className="to">{formatValue(feature, s.to ?? null)}</span>
            </>
          )}
        </div>
      )}
      {result && <div className="small muted">Reason given: {result.decision.note.replace(/\.+$/, "")}.</div>}
      {proposal && (
        <div className="q">
          <div>{proposal.question}</div>
          {asksScope && onChoose && (
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button className={`btn btn-sm${choice === "standing" ? " btn-primary" : ""}`} onClick={() => onChoose("standing")} aria-pressed={choice === "standing"}>
                New standard
              </button>
              <button className={`btn btn-sm${choice === "deal" ? " btn-primary" : ""}`} onClick={() => onChoose("deal")} aria-pressed={choice === "deal"}>
                This deal only
              </button>
              {goldScope && (
                <span className="small muted" style={{ alignSelf: "center" }}>
                  The lawyer in the dataset answered "{goldScope === "standing" ? "new standard" : "this deal only"}".
                </span>
              )}
            </div>
          )}
          {asksScope && choice && (
            <div className="chosen" style={{ marginTop: 6 }}>
              {choice === "standing"
                ? `Saved: ${describeAssertion(proposal.proposed!.assertion)}${proposal.targetMemoryId ? `, replacing ${proposal.targetMemoryId}` : ""}.`
                : `Saved as an exception for this matter; standing memory is unchanged.`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TestsList({ tests, draft }: { tests: RegressionTest[]; draft: Clause[] }) {
  const results = tests.map((t) => ({ t, pass: runTest(t, draft) }));
  const passed = results.filter((r) => r.pass).length;
  return (
    <>
      <div className="small muted">
        Every lawyer decision becomes a test that future drafts of this matter must pass. This draft passes {passed} of {tests.length}.
      </div>
      {results.map(({ t, pass }) => (
        <div className="finding" key={t.id}>
          <span className={`icon ${pass ? "good" : "bad"}`} aria-hidden>
            {pass ? "✓" : "✗"}
          </span>
          <div>
            <span className="visually-hidden">{pass ? "Passes:" : "Fails:"}</span>
            <span className="mono">§{t.clause}</span> {describeAssertion(t.assertion)}
          </div>
        </div>
      ))}
    </>
  );
}
