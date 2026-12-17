import { MATTERS, loadSummary, pct, useAsync, usd, POLICY_LABEL, modelLabel } from "../data";
import { href } from "../router";
import { LineChart, Legend } from "../components/Charts";
import { RedlineText } from "../components/Redline";
import { f1ByPosition, groupRuns, laterRecall } from "../aggregate";
import type { RunSummary } from "../../../src/core/results";

const POLICY_COLOR: Record<string, string> = { frozen: "var(--series-1)", naive: "var(--series-2)", scoped: "var(--series-3)" };

function headline(runs: RunSummary[]) {
  const llm = runs.filter((r) => r.model !== "rules");
  const family = llm.length ? (llm.find((r) => /sonnet/.test(r.model))?.model ?? llm[0].model) : "rules";
  const pick = (policy: string) => runs.filter((r) => r.model === family && r.policy === policy && r.variant === (family === "rules" ? "rules" : "structured-audit"));
  const scoped = pick("scoped");
  const frozen = pick("frozen");
  const best = groupRuns(scoped)[0];
  return { family, scoped, frozen, naive: pick("naive"), best };
}

export function Overview() {
  const summary = useAsync(loadSummary, []);
  const decisions = MATTERS.reduce((n, m) => n + m.decisions.length, 0);
  const kestrel = MATTERS.find((m) => m.id === "northstar-3-kestrel")!;
  const cap = kestrel.original.find((c) => c.id === "8.1")!;
  const capFinal = kestrel.lawyerFinal.find((c) => c.id === "8.1")!;
  const agentCap = "Each party's aggregate liability under this Agreement shall not exceed the fees paid or payable in the preceding twelve (12) months.";
  const h = summary.data ? headline(summary.data.runs) : null;
  const series = h
    ? (["frozen", "naive", "scoped"] as const).map((p) => ({ key: p, label: POLICY_LABEL[p], color: POLICY_COLOR[p], values: f1ByPosition(h[p]) }))
    : [];

  return (
    <div className="page">
      <div className="hero">
        <div>
          <div className="kicker">Redline Loop · an independent prototype</div>
          <h1>Lawyer edits in, a better contract agent out.</h1>
          <p className="lede">
            A contract agent redlines the counterparty's paper from the client's memory, and a lawyer fixes the draft. Redline Loop reads the lawyer's final against the agent's draft, traces every difference to the memory item behind
            it, asks the lawyer whether each change is a new standard or a one off, writes a regression test for every decision, and measures whether the next draft gets better.
          </p>
          <div className="btn-row" style={{ marginTop: 18 }}>
            <a className="btn btn-primary" href={href("matters", "northstar-3-kestrel")}>
              Walk through the Kestrel MSA
            </a>
            <a className="btn" href={href("experiments")}>
              See the experiments
            </a>
            <a className="btn" href={href("try")}>
              Edit a draft in Word and upload it
            </a>
          </div>
        </div>
        <div className="card card-pad">
          <h3>The loop</h3>
          <ol className="steps">
            <li>
              <div>
                <b>Draft from memory.</b> The client asks in Slack for a review. The agent redlines as tracked changes and cites the memory item behind each change.
              </div>
            </li>
            <li>
              <div>
                <b>Markup audit.</b> Deterministic checks test the draft against every memory item and catch slips like "thirty (60) days"; the agent gets one pass to fix what they find.
              </div>
            </li>
            <li>
              <div>
                <b>Lawyer review.</b> The lawyer edits the draft and sends the final, with or without saying why.
              </div>
            </li>
            <li>
              <div>
                <b>Signals.</b> Draft and final are compared decision by decision, not word by word: kept, different, missed or undone, each traced to the memory item that caused it.
              </div>
            </li>
            <li>
              <div>
                <b>Learn with scope.</b> One question per difference: new standard, or this deal only? Memory updates, and every decision becomes a regression test.
              </div>
            </li>
          </ol>
        </div>
      </div>

      {h?.best && (
        <section className="section">
          <div className="stat-row">
            <div className="card stat">
              <div className="v">{pct(laterRecall(h.scoped))}</div>
              <div className="l">of the lawyer's decisions on later matters already in the draft with scoped learning, against {pct(laterRecall(h.frozen))} with frozen memory</div>
            </div>
            <div className="card stat">
              <div className="v">{h.best.lawyerEditWords.toFixed(0)}</div>
              <div className="l">words per matter the lawyer still changed in the best configuration</div>
            </div>
            <div className="card stat">
              <div className="v">{decisions}</div>
              <div className="l">regression tests written from 12 lawyer finals, one per decision</div>
            </div>
            <div className="card stat">
              <div className="v">{h.family === "rules" ? "$0" : usd(h.best.costPerMatter)}</div>
              <div className="l">{h.family === "rules" ? "per matter for the rules baseline, which calls no model" : `per matter for ${modelLabel(h.family)}, fix pass included`}</div>
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <h2>A silent edit is a decision too</h2>
        <p className="muted">
          In the Northstar example from Blackletter's launch film, memory holds "Cap at 12 months of fees", approved by J. Lee, and a lawyer's chat line "Remember this for Northstar" is saved to memory. In the home page animation the
          lawyer also changes the agent's 12 to 6 and simply sends the file. That edit raises a question only the lawyer can answer: is 6 months Northstar's new standard, or only for this deal? This prototype is built around that
          question.
        </p>
        <div className="grid-3">
          <div className="card card-pad">
            <div className="kicker">1 · Agent's draft, §8.1</div>
            <p className="doc" style={{ padding: 14, boxShadow: "none", margin: "6px 0" }}>
              <RedlineText before={cap.text} after={agentCap} author="agent" />
            </p>
            <div className="note">
              <b>From N-01</b>
              <div>Cap each party's aggregate liability at 12 months of fees · approved position · Northstar MSA 2023 · §8.1 · by J. Lee</div>
            </div>
          </div>
          <div className="card card-pad">
            <div className="kicker">2 · Lawyer's final, §8.1</div>
            <p className="doc" style={{ padding: 14, boxShadow: "none", margin: "6px 0" }}>
              <RedlineText before={agentCap} after={capFinal.text} author="lawyer" />
            </p>
            <div className="note lawyer">
              <b>Jamie Lee</b>
              <div>Changed the cap and sent the final. The only chat line was about renewal.</div>
            </div>
          </div>
          <div className="card card-pad">
            <div className="kicker">3 · What the loop does</div>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18, display: "grid", gap: 6 }}>
              <li>
                <span className="pill pill-bad">Override</span> of N-01 in §8.1: 12 → 6 months of fees.
              </li>
              <li>Asks Jamie: new standard for Northstar, or only for Kestrel?</li>
              <li>New standard: a new item supersedes N-01 with this matter as its source. This deal only: an exception tied to Kestrel.</li>
              <li>Writes the test "Liability cap: 6 months of fees" for the Kestrel MSA.</li>
              <li>
                The next Northstar MSA, <a href={href("matters", "northstar-4-orbit")}>Orbit Payments</a>, is drafted at 6.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {h && (
        <section className="section">
          <h2>Learning with scope beats learning everything</h2>
          <p className="muted">
            Decision F1 by a matter's place in its client's history, for {modelLabel(h.family)}. Scoped learning keeps the gains of learning without turning one deal's exception into the client's default. <a href={href("experiments")}>All experiments →</a>
          </p>
          <div className="card card-pad">
            <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />
            <LineChart series={series} xLabels={["1st matter", "2nd matter", "3rd matter", "4th matter"]} yLabel="Decision F1 against the lawyer's final" />
          </div>
        </section>
      )}

      <section className="section">
        <h2>What is in the repository</h2>
        <div className="grid-3">
          <div className="card card-pad">
            <h3>Real Word files</h3>
            <p className="small muted">The agent's draft downloads as a .docx with w:ins and w:del revisions and a margin comment naming the memory item behind each change. Edit it in Word with Track Changes on and upload it back; the reader separates the agent's revisions from yours, even inside each other.</p>
          </div>
          <div className="card card-pad">
            <h3>Deterministic checks</h3>
            <p className="small muted">Sixteen term extractors read liability caps, renewal, notice and payment periods, governing law, indemnities, confidentiality terms, residuals, warranties and data use in many phrasings. They power the markup audit, the scoring and the regression tests, with no model in the loop.</p>
          </div>
          <div className="card card-pad">
            <h3>An evaluation harness</h3>
            <p className="small muted">Experiments over memory presentation, the audit fix pass, edit tool design, memory policy and models, with cost and latency per matter, cached model calls, a rules baseline and {decisions} labeled lawyer decisions across twelve matters.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
