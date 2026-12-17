import { redlineDiff } from "../../../src/core/diff";
import type { AuditFinding, ClauseOutcome, Clause } from "../../../src/core/types";

export type Author = "agent" | "lawyer";

export function RedlineText({ before, after, author }: { before: string; after: string; author: Author }) {
  if (before === after) return <span>{after}</span>;
  const segs = redlineDiff(before, after);
  return (
    <>
      {segs.map((s, i) =>
        s.type === "equal" ? (
          <span key={i}>{s.text}</span>
        ) : s.type === "delete" ? (
          <del key={i} className={author} title={author === "agent" ? "Deleted by the agent" : "Deleted by the lawyer"}>
            {s.text}
          </del>
        ) : (
          <ins key={i} className={author} title={author === "agent" ? "Inserted by the agent" : "Inserted by the lawyer"}>
            {s.text}
          </ins>
        ),
      )}
    </>
  );
}

const OUTCOME: Record<ClauseOutcome, { label: string; cls: string; hint: string }> = {
  untouched: { label: "Untouched", cls: "pill-neutral", hint: "Neither the agent nor the lawyer changed this clause." },
  kept: { label: "Kept", cls: "pill-good", hint: "The lawyer kept the agent's change word for word." },
  modified: { label: "Modified", cls: "pill-warn", hint: "The lawyer changed the agent's wording." },
  reverted: { label: "Reverted", cls: "pill-bad", hint: "The lawyer put the counterparty's wording back." },
  missed: { label: "Missed", cls: "pill-bad", hint: "The lawyer changed a clause the agent left alone." },
};

export function OutcomePill({ outcome }: { outcome: ClauseOutcome }) {
  const o = OUTCOME[outcome];
  return (
    <span className={`pill ${o.cls}`} title={o.hint}>
      {o.label}
    </span>
  );
}

export interface MarginNote {
  author: Author;
  title: string;
  body?: string;
}

export function DocumentView({
  title,
  subtitle,
  base,
  revised,
  author,
  notes = {},
  outcomes,
  findings = [],
}: {
  title: string;
  subtitle?: string;
  base: Clause[];
  revised: Clause[];
  author: Author;
  notes?: Record<string, MarginNote[]>;
  outcomes?: Record<string, ClauseOutcome>;
  findings?: AuditFinding[];
}) {
  const byId = new Map(revised.map((c) => [c.id, c]));
  return (
    <article className="doc" aria-label={title}>
      <div className="doc-title">{title}</div>
      {subtitle && <div className="doc-sub">{subtitle}</div>}
      {base.map((c) => {
        const r = byId.get(c.id) ?? c;
        const changed = r.text !== c.text;
        const ns = notes[c.id] ?? [];
        const fs = findings.filter((f) => f.clause === c.id);
        return (
          <section key={c.id} className={`clause${changed ? " changed" : ""}`} id={`clause-${c.id}`}>
            <p style={{ margin: 0 }}>
              <span className="num">{c.id}</span> {c.heading && <span className="head">{c.heading}.</span>}{" "}
              <RedlineText before={c.text} after={r.text} author={author} />
            </p>
            <aside className="margin">
              {outcomes?.[c.id] && outcomes[c.id] !== "untouched" && (
                <div>
                  <OutcomePill outcome={outcomes[c.id]} />
                </div>
              )}
              {ns.map((n, i) => (
                <div key={i} className={`note${n.author === "lawyer" ? " lawyer" : ""}`}>
                  <b>{n.title}</b>
                  {n.body && <div>{n.body}</div>}
                </div>
              ))}
              {fs.map((f) => (
                <div key={f.id} className="note" style={{ borderLeftColor: f.severity === "error" ? "var(--bad)" : "var(--warn)", background: f.severity === "error" ? "var(--bad-bg)" : "var(--warn-bg)" }}>
                  <b>{f.kind === "memory" ? "Markup audit" : "Drafting check"}</b>
                  <div>{f.message}</div>
                </div>
              ))}
            </aside>
          </section>
        );
      })}
    </article>
  );
}
