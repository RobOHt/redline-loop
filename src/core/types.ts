// Shared types for Redline Loop.
//
// A matter is one contract a client sends in for review. The agent redlines the
// counterparty's paper from the client's memory, a deterministic markup audit
// checks the draft, and a lawyer produces the final. Comparing the agent's draft
// with the lawyer's final yields signals, memory proposals and regression tests.

export interface Clause {
  /** Stable id, the clause number as printed, e.g. "9.1". */
  id: string;
  /** Short heading, e.g. "Limitation of Liability". */
  heading: string;
  /** Clause body without the number and heading. */
  text: string;
}

export type DocumentType = "MSA" | "NDA" | "Pilot Agreement" | "Purchase Agreement";

export interface Client {
  id: string;
  name: string;
  description: string;
  /** Lawyer who usually handles the client. */
  lawyer: string;
  /** Memory as it stood before the first matter in the dataset. */
  seedMemory: MemoryItem[];
}

/** Values a feature extractor can return. */
export type FeatureValue = number | boolean | string;

/**
 * A checkable statement about a contract. Feature assertions compare an extracted
 * value; phrase assertions look for wording that no typed extractor covers.
 */
export type Assertion =
  | { kind: "feature"; feature: string; op: "eq" | "lte" | "gte"; value: FeatureValue }
  | { kind: "phrase"; label: string; pattern: string; clauseHint?: string; expect: boolean; /** Clause library wording that satisfies it. */ example?: string };

export type MemoryKind = "preference" | "requirement" | "instruction" | "exception";

export interface Provenance {
  /** How the item came to exist. */
  how: "approved position" | "standing instruction" | "lawyer edit" | "lawyer chat" | "seed";
  /** Matter or document the item came from, e.g. "Northstar MSA 2023". */
  source: string;
  clause?: string;
  by?: string;
  date: string;
}

export interface MemoryItem {
  id: string;
  client: string;
  kind: MemoryKind;
  /** Plain statement shown to the agent and the lawyer. */
  text: string;
  assertion: Assertion;
  provenance: Provenance;
  status: "active" | "superseded";
  /** Document types the item applies to; all types when absent. */
  docTypes?: DocumentType[];
  /** For an exception, the only matter it applies to. */
  matterId?: string;
  supersedes?: string;
  supersededBy?: string;
}

/** A decision the lawyer made in the final, written as an assertion on one clause. */
export interface Decision {
  id: string;
  clause: string;
  assertion: Assertion;
  /** Lawyer's choice when the system asks: does this carry over to future matters? */
  scope: "standing" | "deal";
  /** Why, in the lawyer's words, as it would appear in a review note. */
  note: string;
  /** Explicit instruction such as "Remember this for Northstar." */
  explicit?: boolean;
}

export interface Matter {
  id: string;
  client: string;
  /** Display name of the client, e.g. "Halden Bio". */
  clientName: string;
  title: string;
  documentType: DocumentType;
  counterparty: string;
  /** ISO date, used to order a client's matters. */
  date: string;
  /** The client's request as sent in Slack or email. */
  request: string;
  /** Counterparty paper as received. */
  original: Clause[];
  /** Final text after lawyer review. */
  lawyerFinal: Clause[];
  lawyer: string;
  /** Gold decisions behind the lawyer's final. */
  decisions: Decision[];
  /** Chat message the lawyer typed during review, if any. */
  lawyerChat?: string;
}

export interface Dataset {
  version: string;
  generatedAt: string;
  clients: Client[];
  matters: Matter[];
}

// Agent ---------------------------------------------------------------------

export interface AgentEdit {
  clause: string;
  /** Full replacement text for the clause body. */
  newText: string;
  reason: string;
  /** Memory item ids that motivated the edit. */
  memoryRefs: string[];
}

export interface AgentUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  calls: number;
}

export interface AgentDraft {
  matterId: string;
  model: string;
  variant: string;
  clauses: Clause[];
  edits: AgentEdit[];
  summary: string;
  questions: string[];
  /** Audit findings that triggered the fix pass, if one ran. */
  auditBeforeFix?: AuditFinding[];
  usage: AgentUsage;
  /** Edits the harness rejected (unknown clause, find text not present). */
  rejectedEdits: { clause: string; problem: string }[];
}

// Audit ---------------------------------------------------------------------

export interface AuditFinding {
  id: string;
  kind: "memory" | "drafting";
  severity: "error" | "warning";
  clause?: string;
  memoryId?: string;
  message: string;
  /** Text the finding is about. */
  evidence?: string;
}

// Comparison ----------------------------------------------------------------

export type ClauseOutcome = "untouched" | "kept" | "modified" | "reverted" | "missed";

export interface ClauseComparison {
  clause: string;
  heading: string;
  outcome: ClauseOutcome;
  original: string;
  agent: string;
  lawyer: string;
  memoryRefs: string[];
}

export type DecisionOutcome = "matched" | "conflict" | "missed";

export interface DecisionResult {
  decision: Decision;
  outcome: DecisionOutcome;
  originalValue: FeatureValue | null;
  agentValue: FeatureValue | null;
  lawyerValue: FeatureValue | null;
  /** Memory items the agent cited on this clause. */
  agentRefs: string[];
  /** Active memory items whose assertion covers the same feature. */
  coveringMemory: string[];
}

export interface UnrequestedChange {
  clause: string;
  feature: string;
  originalValue: FeatureValue | null;
  agentValue: FeatureValue | null;
  agentRefs: string[];
}

export type SignalType =
  | "override" // lawyer changed a position the agent took from memory
  | "ignored-memory" // memory covered it, the agent did not apply it
  | "new-decision" // lawyer decided something memory does not cover
  | "unrequested" // agent changed something the lawyer left as drafted
  | "instruction"; // explicit "remember this" from the lawyer

export interface Signal {
  id: string;
  type: SignalType;
  matterId: string;
  clause: string;
  feature?: string;
  memoryId?: string;
  from?: FeatureValue | null;
  to?: FeatureValue | null;
  summary: string;
  decisionId?: string;
}

export interface MemoryProposal {
  id: string;
  signalId: string;
  action: "update" | "add" | "exception" | "none";
  /** What the lawyer is asked. */
  question: string;
  /** Item that would be written if the lawyer says "new standard". */
  proposed?: MemoryItem;
  /** Item that would be written if the lawyer says "this deal only". */
  exception?: MemoryItem;
  targetMemoryId?: string;
}

export interface RegressionTest {
  id: string;
  matterId: string;
  clause: string;
  assertion: Assertion;
  description: string;
  fromSignal?: string;
}

export interface MatterComparison {
  matterId: string;
  clauses: ClauseComparison[];
  decisions: DecisionResult[];
  unrequested: UnrequestedChange[];
  signals: Signal[];
  proposals: MemoryProposal[];
  tests: RegressionTest[];
  metrics: MatterMetrics;
}

export interface MatterMetrics {
  decisions: number;
  matched: number;
  conflicts: number;
  missed: number;
  unrequested: number;
  /** Decided terms the agent moved away from the counterparty's paper. */
  agentChanges: number;
  /** Of those, the ones that match the lawyer's decision. */
  correctChanges: number;
  precision: number;
  recall: number;
  f1: number;
  /** Words inserted plus deleted across the agent's redline. */
  redlineWords: number;
  /** Words the lawyer still had to change in the agent's draft. */
  lawyerEditWords: number;
  clausesKept: number;
  clausesModified: number;
  clausesReverted: number;
  clausesMissed: number;
}
