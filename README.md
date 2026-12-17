# Redline Loop

Lawyer edits in, a better contract agent out.

**Live demo: https://roboht.github.io/redline-loop/**

![The workbench on the Kestrel MSA, with the agent's tracked changes, the memory item behind each one, and the signals the lawyer's final produced](docs/screenshot.png)

A contract agent redlines the counterparty's paper from the client's memory, and a lawyer fixes the draft. Redline Loop reads the lawyer's final against the agent's draft, traces every difference to the memory item behind it, asks the lawyer whether each change is a new standard or a one off, writes a regression test for every decision, and measures whether the next draft gets better.

I built it as a working answer to Blackletter's Machine Learning Engineer posting, which asks for "evaluations that measure real-world outcomes" and "feedback loops that use lawyer review and final work product". The scenario comes from the Northstar MSA example in Blackletter's launch film, where memory holds "Cap at 12 months of fees" approved by J. Lee, and the home page animation shows the lawyer changing the agent's 12 to 6 before sending the file. That silent edit is a decision too, and it raises a question only the lawyer can answer, namely whether 6 months is Northstar's new standard or an exception for this deal. This repository is built around that question. It is an independent prototype and is not affiliated with Blackletter.

## What the site does

- **Workbench.** Twelve matters for three invented clients. For each one you see the client's Slack request, the agent's redline as tracked changes with the memory item behind every change in the margin, the markup audit before and after the agent's fix pass, the lawyer's final, and what the lawyer changed in the agent's draft. The Signals tab traces each difference to its memory item and asks the scope question; your answers update the client's memory for the next matter.
- **Experiments.** Decision F1, precision, recall, words the lawyer still had to change, memory compliance, cost and latency for every run: memory policies over each client's matters in date order, memory presentation, the audit fix pass, edit tool design and model choice, with a rules-only baseline.
- **Try it.** Download the agent's draft as a real .docx, edit it in Word with Track Changes on, and upload it back. The reader separates the agent's revisions from yours, even when you edit inside the agent's insertion, reads the decisions in your final and shows the signals they produce. You can also run the agent live in your browser with your own Anthropic or OpenRouter key.
- **Method.** How the scoring works, the term extractors, the dataset and the limits.

## How the loop works

1. **Draft from memory.** The agent gets the contract, the client's request and the client's memory as structured items with ids and provenance ("approved position · Northstar MSA 2023 · §8.1 · by J. Lee"). It answers with structured find and replace edits and cites the memory items behind each one. The harness applies the edits deterministically and rejects edits that do not fit the document.
2. **Markup audit.** Sixteen deterministic term extractors check the draft against every applicable memory item, and drafting checks catch mismatched numbers ("thirty (60)"), references to missing sections, undefined capitalized terms, emptied clauses and unbalanced parentheses. The agent gets one pass to fix what the audit finds.
3. **Compare with the lawyer's final, decision by decision.** Each lawyer decision is a checkable assertion on a clause. The draft either matched it, took a different position, or missed it; changes the lawyer undid count as unrequested. Wording differences do not count against the agent.
4. **Signals and proposals.** Overrides of memory, explicit instructions, new decisions, memory the agent ignored and unrequested changes, each attributed to the memory item that caused it. Overrides and new decisions ask the lawyer one question: new standard, or this deal only?
5. **Learn with scope.** Standing answers supersede the memory item with the matter as its new source; deal only answers become exceptions tied to that matter. Every decision becomes a regression test.

## Results

The experiments page has the full tables. On the rules-only baseline, which applies memory with clause templates and calls no model:

| Memory policy | Decision F1 | Precision | Recall | Words left to fix per matter |
|---|---|---|---|---|
| Frozen memory | 0.620 | 86% | 48% | 42.3 |
| Learns every lawyer edit | 0.797 | 87% | 73% | 28.3 |
| Learns with the lawyer's scope | 0.847 | 93% | 78% | 21.3 |

Learning from lawyer finals helps, and learning with the lawyer's scope helps more, because the naive policy turns Harbor's net 30 and Lakeshore's three year term into defaults for later deals.

## How it was tested

- **Unit tests.** `npm test` runs 145 Vitest tests covering the term extractors on many phrasings, the redline diff, the .docx writer and reader (including a lawyer's revision nested inside the agent's insertion, the way Word saves it), the dataset's integrity (every final satisfies its decisions, every changed term is labeled, every matter round trips through a tracked changes .docx), the comparison and signals, the memory policies, the rules baseline and the agent harness against a mock model.
- **Acceptance tests.** Every main flow was driven in a real browser on the live site, including uploading a Word file with nested tracked changes. Screenshots are in [docs/uat](docs/uat).

## Run it locally

```bash
npm install
npm test
npm run experiments -- --only baseline   # rules baseline, no key needed
npm run report                            # scores runs into web/public/data
npm run dev                               # http://localhost:5178/redline-loop/
```

Model experiments read a key from `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY`, or from `~/.config/openrouter/key` or `~/.config/anthropic/key`, and cache every call under `.cache/llm/`:

```bash
npm run experiments -- --only context,tool,loop,models --repeats 2
```

## Repository layout

```
src/core        types, term extractors, redline diff, .docx reader and writer, markup audit, comparison, memory policies
src/agent       prompts, structured output, edit tools, the harness with its audit fix pass, model callers, rules baseline
src/data        the twelve matters, three clients and their seed memory
src/pipeline    experiment runner and report
web/            the site (React, Vite), built to GitHub Pages
results/runs    every run's drafts, committed so the report can be re-scored
tests/          Vitest suites
```

## Limits

- Typed extractors cover the terms listed on the Method page; other edits fall back to phrase checks, which are stricter about wording than a lawyer would be.
- Clauses are single paragraphs, and the .docx reader ignores formatting changes.
- The lawyer finals were written by me to exercise the loop. They are plausible positions, not legal advice, and the clients, companies and people are fictional.
- Twelve matters show the mechanics and the direction of each effect; they are not enough to rank close models.

## License

MIT
