import { CLIENTS, MATTERS } from "../data";
import { FEATURES } from "../../../src/core/features";
import { VARIANTS } from "../../../src/agent/agent";
import { href } from "../router";

const REPO = "https://github.com/RobOHt/redline-loop";

export function Method() {
  const decisions = MATTERS.flatMap((m) => m.decisions);
  const deal = decisions.filter((d) => d.scope === "deal").length;
  const explicit = decisions.filter((d) => d.explicit).length;
  return (
    <div className="page page-narrow">
      <div className="kicker">Method</div>
      <h1>How the loop is scored</h1>
      <p className="lede">
        The question is not whether the agent's words match the lawyer's words, because two correct redlines rarely do. The question is whether the agent took the positions the lawyer took, and how much the lawyer still had to fix.
      </p>

      <section className="section">
        <h2>Decisions, not wording</h2>
        <p>
          Every change a lawyer makes to the counterparty's paper is a decision about a term, written as a checkable assertion on a clause: "liability cap: 6 months of fees", "renews only by written agreement", "governing law: New York", or,
          for wording no extractor types, a phrase such as "Customer may not modify the robots' safety systems". For each decision the agent's draft is <b>matched</b> (it satisfies the assertion), in <b>conflict</b> (it moved the term,
          to a different value) or <b>missed</b> (it left the counterparty's term in place). A term the agent changed that the lawyer put back is <b>unrequested</b>.
        </p>
        <ul>
          <li>
            <b>Recall</b> is matched decisions over all decisions, including decisions to keep the counterparty's term for this deal.
          </li>
          <li>
            <b>Precision</b> counts only terms the agent actually moved: correct moves over all moves, unrequested ones included. An agent that does nothing gets no precision credit for "keep" decisions it satisfied by inaction.
          </li>
          <li>
            <b>Decision F1</b> is their harmonic mean, micro-averaged over matters.
          </li>
          <li>
            <b>Words left to fix</b> is the size of the redline between the agent's draft and the lawyer's final, the closest proxy here for lawyer time.
          </li>
          <li>
            <b>Memory held</b> is the share of applicable memory items the delivered draft satisfies, as the markup audit sees it.
          </li>
        </ul>
      </section>

      <section className="section">
        <h2>Signals and what each one asks</h2>
        <ul>
          <li>
            <b>Override.</b> The lawyer moved a term away from a position memory holds (12 → 6 months). It asks: new standard, or this deal only? The answer supersedes the memory item, or stores an exception tied to the matter.
          </li>
          <li>
            <b>Instruction.</b> The lawyer said it outright ("Remember this for Northstar"). It becomes a standing item with the chat as its source.
          </li>
          <li>
            <b>New decision.</b> Memory said nothing and the lawyer decided. Same question as an override.
          </li>
          <li>
            <b>Memory not applied.</b> Memory already covered the term and the draft ignored it. Nothing to learn; it is an agent failure and becomes a regression test.
          </li>
          <li>
            <b>Unrequested change.</b> The draft moved a term the lawyer kept, often by applying memory where it does not belong.
          </li>
        </ul>
        <p>Every decision also becomes a regression test that any future draft of the same matter must pass, so a fix to the prompt, the memory format or the model can be checked against everything lawyers have already decided.</p>
      </section>

      <section className="section">
        <h2>Memory policies</h2>
        <ul>
          <li>
            <b>Frozen.</b> Memory never changes after the seed.
          </li>
          <li>
            <b>Learns every lawyer edit.</b> Every decision becomes a standing item. It learns fast and also learns the wrong lessons, such as making Harbor's net 30 Northstar's default.
          </li>
          <li>
            <b>Learns with the lawyer's scope.</b> Each decision is applied as the lawyer answered the question: standing decisions update memory, deal only decisions become exceptions for their matter. In the experiments the answers come
            from the dataset's labels; in the workbench, you give them.
          </li>
        </ul>
      </section>

      <section className="section">
        <h2>Harness variants</h2>
        <table className="data card">
          <tbody>
            {VARIANTS.map((v) => (
              <tr key={v.id}>
                <td className="mono">{v.id}</td>
                <td>
                  {v.label}. Memory: {v.memory}; edits: {v.tool === "spans" ? "find and replace spans copied from the clause" : "whole clause rewrites"}; audit fix pass: {v.auditFix ? "yes" : "no"}.
                </td>
              </tr>
            ))}
            <tr>
              <td className="mono">rules</td>
              <td>No model. Applies memory with clause templates in the document's own number style. It cannot read the client's request or handle wording its patterns do not know.</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="section">
        <h2>Term extractors</h2>
        <p className="muted">Deterministic readers used by the audit, the scoring and the tests. Each is tested on several phrasings in tests/features.test.ts.</p>
        <table className="data card">
          <tbody>
            {FEATURES.map((f) => (
              <tr key={f.key}>
                <td className="mono">{f.key}</td>
                <td>{f.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">
          Drafting checks on every changed clause: a number whose words and digits disagree ("thirty (60)"), a reference to a section that does not exist, a capitalized term introduced without a definition, a repeated word, a clause emptied
          instead of marked [Reserved], and unbalanced parentheses.
        </p>
      </section>

      <section className="section">
        <h2>Dataset</h2>
        <p>
          {CLIENTS.length} invented clients, {MATTERS.length} matters on invented counterparty paper, and {decisions.length} labeled lawyer decisions, of which {deal} are "this deal only" and {explicit} came with an explicit "remember this". The
          clients are Northstar (buying software and services on vendors' MSAs), Halden Bio (NDAs with pharma partners, a university and a CRO) and Quarry Robotics (selling robots on customers' pilot and purchase agreements). Each client's
          matters include standing lessons and at least one exception that naive learning gets wrong. The Northstar scenario, numbering included, is adapted from the example in Blackletter's launch film.
        </p>
        <p className="small muted">
          The lawyer finals were written by the author to exercise the loop. They are plausible positions, not legal advice, and the companies and people are fictional.
        </p>
      </section>

      <section className="section">
        <h2>Limits</h2>
        <ul>
          <li>Typed extractors cover the terms listed above; other edits fall back to phrase checks, which are stricter than a lawyer would be about wording.</li>
          <li>Clauses are single paragraphs. The .docx reader handles insertions, deletions and moves, including revisions nested inside another author's insertion, but ignores formatting changes.</li>
          <li>The scoring is deterministic by design, so it can gate a release without an LLM judge. A judge would be the next step for terms no extractor covers.</li>
          <li>Twelve matters are enough to show the mechanics and the direction of each effect, not to rank close models; the experiments report repeats where they were run.</li>
        </ul>
      </section>

      <section className="section">
        <h2>Who built it</h2>
        <p>
          Robin Zhong built Redline Loop as a working answer to Blackletter's Machine Learning Engineer posting, which asks for "evaluations that measure real-world outcomes" and "feedback loops that use lawyer review and final work
          product". It is an independent prototype and is not affiliated with Blackletter. Code, tests, raw drafts and the scoring report are at <a href={REPO}>{REPO.replace("https://", "")}</a>.
        </p>
        <p>
          <a href={href("matters", "northstar-3-kestrel")}>Open the Kestrel MSA walkthrough →</a>
        </p>
      </section>
    </div>
  );
}
