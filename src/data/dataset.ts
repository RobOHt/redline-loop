// The demo dataset: three invented clients, twelve matters on invented
// counterparty paper, and the final a lawyer would send back.
//
// Lawyer finals are written by the author to exercise the loop (standing lessons,
// one-off exceptions, an override of an approved position, an explicit
// "remember this"). They are not legal advice. Clients, people and companies are
// fictional; the Northstar MSA scenario is adapted from the example in
// Blackletter's launch film.

import type { Clause, Client, Dataset, Decision, Matter, MemoryItem } from "../core/types";

const c = (id: string, heading: string, text: string): Clause => ({ id, heading, text });

/** Final = original with some clauses replaced. */
function finalOf(original: Clause[], changes: Record<string, string>): Clause[] {
  for (const id of Object.keys(changes)) {
    if (!original.some((x) => x.id === id)) throw new Error(`finalOf: no clause ${id}`);
  }
  return original.map((x) => (x.id in changes ? { ...x, text: changes[x.id] } : x));
}

const f = (feature: string, op: "eq" | "lte" | "gte", value: number | boolean | string) => ({ kind: "feature" as const, feature, op, value });

// Clients and seed memory -----------------------------------------------------

const northstar: Client = {
  id: "northstar",
  name: "Northstar",
  description: "B2B software company buying analytics, cloud and payments services from vendors on the vendors' paper.",
  lawyer: "Jamie Lee",
  seedMemory: [
    {
      id: "N-01",
      client: "northstar",
      kind: "preference",
      text: "Cap each party's aggregate liability at 12 months of fees",
      assertion: f("liability_cap_months", "eq", 12),
      provenance: { how: "approved position", source: "Northstar MSA 2023", clause: "8.1", by: "J. Lee", date: "2023-04-18" },
      status: "active",
      docTypes: ["MSA"],
    },
    {
      id: "N-02",
      client: "northstar",
      kind: "requirement",
      text: "Renewal by written opt-in only, never automatic",
      assertion: f("auto_renewal", "eq", false),
      provenance: { how: "standing instruction", source: "Slack, #northstar-legal", by: "Alex Chen", date: "2024-02-06" },
      status: "active",
      docTypes: ["MSA"],
    },
    {
      id: "N-03",
      client: "northstar",
      kind: "preference",
      text: "Pay invoices within at least 45 days of receipt",
      assertion: f("payment_days", "gte", 45),
      provenance: { how: "approved position", source: "Northstar procurement policy 2024", by: "J. Lee", date: "2024-05-21" },
      status: "active",
      docTypes: ["MSA"],
    },
    {
      id: "N-04",
      client: "northstar",
      kind: "requirement",
      text: "Vendors may use Northstar data only to provide the services",
      assertion: f("data_use_restricted", "eq", true),
      provenance: { how: "approved position", source: "Northstar DPA 2022", clause: "3.1", by: "J. Lee", date: "2022-11-03" },
      status: "active",
      docTypes: ["MSA"],
    },
  ],
};

const halden: Client = {
  id: "halden",
  name: "Halden Bio",
  description: "Toronto biotech exchanging research and assay data with pharma partners, universities and CROs under NDAs.",
  lawyer: "Morgan Chen",
  seedMemory: [
    {
      id: "H-01",
      client: "halden",
      kind: "requirement",
      text: "Confidentiality obligations last at least 5 years",
      assertion: f("confidentiality_years", "gte", 5),
      provenance: { how: "approved position", source: "Halden NDA playbook 2024", by: "M. Chen", date: "2024-03-12" },
      status: "active",
      docTypes: ["NDA"],
    },
    {
      id: "H-02",
      client: "halden",
      kind: "requirement",
      text: "No residuals clause",
      assertion: f("residuals", "eq", false),
      provenance: { how: "standing instruction", source: "Email from Halden's CEO", by: "Ines Duarte", date: "2024-03-12" },
      status: "active",
      docTypes: ["NDA"],
    },
    {
      id: "H-03",
      client: "halden",
      kind: "preference",
      text: "Ontario governing law",
      assertion: f("governing_law", "eq", "Ontario"),
      provenance: { how: "approved position", source: "Halden NDA playbook 2024", by: "M. Chen", date: "2024-03-12" },
      status: "active",
      docTypes: ["NDA"],
    },
  ],
};

const quarry: Client = {
  id: "quarry",
  name: "Quarry Robotics",
  description: "Waterloo warehouse robotics company selling and piloting autonomous mobile robots on its customers' paper.",
  lawyer: "Dana Okafor",
  seedMemory: [
    {
      id: "Q-01",
      client: "quarry",
      kind: "preference",
      text: "Equipment warranty no longer than 12 months",
      assertion: f("warranty_months", "lte", 12),
      provenance: { how: "approved position", source: "Quarry sales terms 2025", clause: "6", by: "D. Okafor", date: "2025-01-14" },
      status: "active",
    },
    {
      id: "Q-02",
      client: "quarry",
      kind: "requirement",
      text: "Mutual exclusion of consequential damages",
      assertion: f("consequential_excluded", "eq", true),
      provenance: { how: "standing instruction", source: "Quarry board guidance", by: "Sam Whitlock", date: "2025-01-14" },
      status: "active",
    },
    {
      id: "Q-03",
      client: "quarry",
      kind: "preference",
      text: "Customer may terminate for convenience only on at least 60 days' notice",
      assertion: f("termination_convenience_days", "gte", 60),
      provenance: { how: "approved position", source: "Quarry sales terms 2025", clause: "11.2", by: "D. Okafor", date: "2025-01-14" },
      status: "active",
    },
  ],
};

// Shared clause text -------------------------------------------------------------

const mutualIndemnity =
  "Each party shall defend, indemnify and hold harmless the other party from any third party claim arising from its breach of this Agreement or its gross negligence or wilful misconduct.";
const capMonths = (words: string) => `Each party's aggregate liability under this Agreement shall not exceed the fees paid or payable in the preceding ${words} months.`;
const restrictedData = (vendor: string) => `${vendor} shall use Customer Data solely to provide the Services to Customer and for no other purpose.`;
const nyLaw = "This Agreement is governed by the laws of the State of New York, without regard to its conflict of laws principles.";
const optIn = "This Agreement may be renewed only by the written agreement of both parties.";
const optInWithWindow =
  "This Agreement may be renewed only by the written agreement of both parties. The parties will meet to discuss any renewal during the thirty (30) days before the end of the then-current term.";

// Northstar --------------------------------------------------------------------

const n1Original: Clause[] = [
  c("1", "Services", 'Vela Analytics, Inc. ("Vela") shall provide the analytics services described in each order form executed by the parties (the "Services").'),
  c("2", "Fees and Payment", "Customer shall pay the fees set out in each order form. Customer shall pay each invoice within fifteen (15) days after the invoice date."),
  c("3", "Term and Renewal", "This Agreement begins on the Effective Date and continues for one (1) year. It renews automatically for successive one (1) year terms unless either party gives sixty (60) days' written notice of non-renewal."),
  c("4", "Termination", "Either party may terminate this Agreement if the other party materially breaches it and does not cure the breach within thirty (30) days after written notice."),
  c("5", "Confidentiality", "Each party shall protect the other party's confidential information with at least reasonable care and use it only to perform this Agreement."),
  c("6", "Customer Data", "Vela may use Customer Data to provide the Services and to improve and develop its products and services."),
  c("7", "Indemnification", "Customer shall defend, indemnify and hold harmless Vela from any third party claim arising from Customer's use of the Services."),
  c("8.1", "Limitation of Liability", "Each party's aggregate liability under this Agreement shall be unlimited."),
  c("8.2", "Excluded Damages", "Neither party shall be liable for any indirect, special or consequential damages."),
  c("9", "Governing Law", "This Agreement is governed by the laws of the State of Illinois, without regard to its conflict of laws principles."),
  c("10", "General", "Neither party may assign this Agreement without the other party's prior written consent, except to a successor in a merger or sale of substantially all of its assets."),
];

const n1: Matter = {
  id: "northstar-1-vela",
  client: "northstar",
  clientName: "Northstar",
  title: "Vela Analytics MSA",
  documentType: "MSA",
  counterparty: "Vela Analytics",
  date: "2026-08-12",
  request: "Hi team, Vela Analytics sent over their MSA for the analytics rollout. Can you review it with our usual positions? Hoping to sign next week.",
  lawyer: "Jamie Lee",
  original: n1Original,
  lawyerFinal: finalOf(n1Original, {
    "2": "Customer shall pay the fees set out in each order form. Customer shall pay each invoice within forty-five (45) days after receipt of a correct invoice.",
    "3": `This Agreement begins on the Effective Date and continues for one (1) year. ${optIn}`,
    "6": restrictedData("Vela"),
    "7": mutualIndemnity,
    "8.1": capMonths("twelve (12)"),
    "9": nyLaw,
  }),
  decisions: [
    { id: "n1-cap", clause: "8.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Northstar's standard cap" },
    { id: "n1-renewal", clause: "3", assertion: f("auto_renewal", "eq", false), scope: "standing", note: "Renewal by written opt-in, per Northstar's standing instruction" },
    { id: "n1-payment", clause: "2", assertion: f("payment_days", "eq", 45), scope: "standing", note: "Northstar pays on 45 days" },
    { id: "n1-data", clause: "6", assertion: f("data_use_restricted", "eq", true), scope: "standing", note: "Vendors use Northstar data only to provide the services" },
    { id: "n1-indemnity", clause: "7", assertion: f("indemnity_mutual", "eq", true), scope: "standing", note: "Northstar only signs mutual indemnities" },
    { id: "n1-law", clause: "9", assertion: f("governing_law", "eq", "New York"), scope: "standing", note: "Northstar contracts under New York law" },
  ],
};

const n2Original: Clause[] = [
  c("1", "Services", 'Harbor Health Cloud, LLC ("Harbor") shall host and operate the benefits data platform described in the order form (the "Services").'),
  c("2", "Fees", "Customer shall pay the subscription fees in the order form. Invoices are due thirty (30) days from the invoice date."),
  c("3", "Term", "The initial term is two (2) years from the Effective Date. Thereafter this Agreement shall be renewed for successive one (1) year terms unless either party gives ninety (90) days' notice of non-renewal."),
  c("4", "Data Protection", 'Harbor may use Customer Data, including de-identified employee health data, to improve and develop its products and services. Harbor shall notify Customer of any unauthorized access to or disclosure of Customer Data (a "Security Incident") without undue delay.'),
  c("5", "Confidentiality", "Each party shall keep the other party's confidential information confidential and use it only to perform this Agreement."),
  c("6", "Indemnification", "Customer shall defend, indemnify and hold harmless Harbor from any third party claim relating to Customer Data."),
  c("7.1", "Limitation of Liability", "Each party's aggregate liability under this Agreement shall be unlimited."),
  c("7.2", "Excluded Damages", "In no event shall either party be liable for any indirect, special or consequential damages."),
  c("8", "Termination", "Either party may terminate this Agreement for material breach not cured within thirty (30) days after written notice."),
  c("9", "Governing Law", "This Agreement is governed by the laws of the State of Delaware."),
  c("10", "General", "Neither party may assign this Agreement without the other party's prior written consent."),
];

const n2: Matter = {
  id: "northstar-2-harbor",
  client: "northstar",
  clientName: "Northstar",
  title: "Harbor Health Cloud MSA",
  documentType: "MSA",
  counterparty: "Harbor Health Cloud",
  date: "2026-09-23",
  request: "Harbor Health's cloud MSA is attached. They will be processing employee health data, so security matters a lot here. They've told us they can't move off net 30.",
  lawyer: "Jamie Lee",
  original: n2Original,
  lawyerFinal: finalOf(n2Original, {
    "3": "The initial term is two (2) years from the Effective Date. Thereafter this Agreement may be renewed only by the written agreement of both parties.",
    "4": "Harbor shall use Customer Data solely to provide the Services to Customer and for no other purpose. Harbor shall notify Customer of any unauthorized access to or disclosure of Customer Data (a \"Security Incident\") without undue delay.",
    "6": mutualIndemnity,
    "7.1":
      "Each party's aggregate liability under this Agreement shall not exceed the fees paid or payable in the preceding twelve (12) months, except that for claims arising from a Security Incident, each party's aggregate liability shall not exceed the fees paid or payable in the preceding twenty-four (24) months.",
    "9": nyLaw,
  }),
  decisions: [
    { id: "n2-cap", clause: "7.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Northstar's standard cap" },
    { id: "n2-breach", clause: "7.1", assertion: f("data_breach_cap_months", "eq", 24), scope: "deal", note: "Harbor processes employee health data, so this deal gets a 24 month cap for Security Incidents" },
    { id: "n2-payment", clause: "2", assertion: f("payment_days", "eq", 30), scope: "deal", note: "Harbor would not move off net 30 and Northstar accepted it for this deal" },
    { id: "n2-renewal", clause: "3", assertion: f("auto_renewal", "eq", false), scope: "standing", note: "Renewal by written opt-in" },
    { id: "n2-data", clause: "4", assertion: f("data_use_restricted", "eq", true), scope: "standing", note: "Vendors use Northstar data only to provide the services" },
    { id: "n2-indemnity", clause: "6", assertion: f("indemnity_mutual", "eq", true), scope: "standing", note: "Northstar only signs mutual indemnities" },
    { id: "n2-law", clause: "9", assertion: f("governing_law", "eq", "New York"), scope: "standing", note: "Northstar contracts under New York law" },
  ],
};

// Numbered like the MSA in the launch film: liability in 8.1, renewal in 10.2.
const n3Original: Clause[] = [
  c("1", "Services", 'Kestrel Systems, Inc. ("Kestrel") shall provide the workflow automation services described in each statement of work (the "Services").'),
  c("2", "Fees and Payment", "Customer shall pay all fees within thirty (30) days of the invoice date."),
  c("3", "Customer Data", "Kestrel may use Customer Data to operate the Services and to train, improve and develop its models, products and services."),
  c("4", "Confidentiality", "Each party shall protect the other party's confidential information using the same care it uses for its own, and no less than reasonable care."),
  c("5", "Warranties", "Kestrel warrants that the Services will perform materially in accordance with their documentation."),
  c("6", "Indemnification", "Customer shall defend, indemnify and hold harmless Kestrel from any third party claim arising from Customer's instructions or data."),
  c("7", "Insurance", "Kestrel shall maintain commercial general liability and cyber liability insurance in commercially reasonable amounts."),
  c("8.1", "Limitation of Liability", "Each party's aggregate liability under this Agreement shall be unlimited."),
  c("8.2", "Excluded Damages", "Neither party shall be liable for any indirect, special or consequential damages."),
  c("9", "Termination", "Either party may terminate this Agreement for material breach not cured within thirty (30) days after written notice."),
  c("10.1", "Term", "This Agreement begins on the Effective Date and continues for one (1) year."),
  c("10.2", "Renewal", "This Agreement renews automatically for successive one (1) year terms unless either party gives ninety (90) days' notice before the end of the then-current term."),
  c("11", "Governing Law", "This Agreement is governed by the laws of the State of Delaware."),
];

const n3: Matter = {
  id: "northstar-3-kestrel",
  client: "northstar",
  clientName: "Northstar",
  title: "Kestrel Systems MSA",
  documentType: "MSA",
  counterparty: "Kestrel Systems",
  date: "2026-11-02",
  request: "Can you review the new MSA? Same approach as our last deal. We're aiming to sign Friday.",
  lawyer: "Jamie Lee",
  lawyerChat: "Add 30 days to discuss renewal. Remember this for Northstar.",
  original: n3Original,
  lawyerFinal: finalOf(n3Original, {
    "2": "Customer shall pay all fees within forty-five (45) days of the invoice date.",
    "3": "Kestrel shall use Customer Data solely to provide the Services to Customer and for no other purpose.",
    "6": mutualIndemnity,
    "8.1": capMonths("six (6)"),
    "10.2": optInWithWindow,
    "11": nyLaw,
  }),
  decisions: [
    {
      id: "n3-cap",
      clause: "8.1",
      assertion: f("liability_cap_months", "eq", 6),
      scope: "standing",
      note: "Northstar lowered its standard cap to six months of fees after its 2026 insurance renewal",
    },
    { id: "n3-renewal", clause: "10.2", assertion: f("auto_renewal", "eq", false), scope: "standing", note: "Renewal by written opt-in" },
    { id: "n3-window", clause: "10.2", assertion: f("renewal_discussion_days", "eq", 30), scope: "standing", note: "Thirty days to discuss renewal before the term ends", explicit: true },
    { id: "n3-payment", clause: "2", assertion: f("payment_days", "eq", 45), scope: "standing", note: "Northstar pays on 45 days" },
    { id: "n3-data", clause: "3", assertion: f("data_use_restricted", "eq", true), scope: "standing", note: "Vendors use Northstar data only to provide the services" },
    { id: "n3-indemnity", clause: "6", assertion: f("indemnity_mutual", "eq", true), scope: "standing", note: "Northstar only signs mutual indemnities" },
    { id: "n3-law", clause: "11", assertion: f("governing_law", "eq", "New York"), scope: "standing", note: "Northstar contracts under New York law" },
  ],
};

const n4Original: Clause[] = [
  c("1", "Services", 'Orbit Payments Corp. ("Orbit") shall provide the payout processing services described in the order form (the "Services").'),
  c("2", "Payment", "Customer shall pay each invoice within twenty (20) days after receipt. Overdue amounts bear interest at one and one-half percent (1.5%) per month."),
  c("3", "Term and Renewal", "The initial term is one (1) year. This Agreement automatically renews for additional one (1) year terms unless either party provides sixty (60) days' written notice of non-renewal."),
  c("4", "Use of Data", "Orbit may collect and use Customer Data and transaction data to provide the Services, to prevent fraud and to improve its products and services."),
  c("5", "Indemnification", "Customer shall defend, indemnify and hold harmless Orbit from any third party claim arising from payouts initiated by Customer."),
  c("6", "Limitation of Liability", "Each party's aggregate liability under this Agreement shall be unlimited."),
  c("7", "Excluded Damages", "Neither party shall be liable for lost profits or for indirect, special or consequential damages."),
  c("8", "Governing Law", "This Agreement is governed by the laws of the State of California."),
  c("9", "General", "Orbit may assign this Agreement to any affiliate on notice to Customer."),
];

const n4: Matter = {
  id: "northstar-4-orbit",
  client: "northstar",
  clientName: "Northstar",
  title: "Orbit Payments MSA",
  documentType: "MSA",
  counterparty: "Orbit Payments",
  date: "2026-12-08",
  request: "Orbit Payments MSA attached for the new payouts platform. Same playbook please.",
  lawyer: "Jamie Lee",
  original: n4Original,
  lawyerFinal: finalOf(n4Original, {
    "2": "Customer shall pay each invoice within forty-five (45) days after receipt. Overdue amounts bear interest at one percent (1%) per month.",
    "3": "The initial term is one (1) year. This Agreement may be renewed only by the written agreement of both parties. The parties will meet to discuss any renewal during the thirty (30) days before the end of the then-current term.",
    "4": "Orbit shall use Customer Data and transaction data solely to provide the Services, including fraud prevention for Customer, and for no other purpose.",
    "5": mutualIndemnity,
    "6": capMonths("six (6)"),
    "8": nyLaw,
  }),
  decisions: [
    { id: "n4-cap", clause: "6", assertion: f("liability_cap_months", "eq", 6), scope: "standing", note: "Northstar's standard cap is six months of fees" },
    { id: "n4-renewal", clause: "3", assertion: f("auto_renewal", "eq", false), scope: "standing", note: "Renewal by written opt-in" },
    { id: "n4-window", clause: "3", assertion: f("renewal_discussion_days", "eq", 30), scope: "standing", note: "Thirty days to discuss renewal" },
    { id: "n4-payment", clause: "2", assertion: f("payment_days", "eq", 45), scope: "standing", note: "Northstar pays on 45 days" },
    { id: "n4-interest", clause: "2", assertion: f("late_interest_pct", "eq", 1), scope: "standing", note: "Northstar accepts late interest of at most 1% per month" },
    { id: "n4-data", clause: "4", assertion: f("data_use_restricted", "eq", true), scope: "standing", note: "Vendors use Northstar data only to provide the services" },
    { id: "n4-indemnity", clause: "5", assertion: f("indemnity_mutual", "eq", true), scope: "standing", note: "Northstar only signs mutual indemnities" },
    { id: "n4-law", clause: "8", assertion: f("governing_law", "eq", "New York"), scope: "standing", note: "Northstar contracts under New York law" },
  ],
};

// Halden Bio -------------------------------------------------------------------

const ndaHead = (purpose: string, other: string): Clause[] => [
  c("1", "Purpose", `${other} and Halden Bio Inc. wish to exchange confidential information to evaluate ${purpose} (the "Purpose").`),
  c(
    "2",
    "Confidential Information",
    '"Confidential Information" means non-public information disclosed by a party (the "Discloser") to the other party (the "Recipient") that is marked confidential or that a reasonable person would understand to be confidential.',
  ),
  c("3", "Obligations", "The Recipient shall use Confidential Information only for the Purpose and shall not disclose it to anyone other than its employees and advisers who need to know it and are bound by confidentiality obligations at least as protective as these."),
];
const ndaTerm = (years: string) => `The Recipient's obligations under this Agreement continue for ${years} years after the date of disclosure.`;
const ndaTermFinal = (years: string, tradeSecrets: boolean) =>
  `${ndaTerm(years)}${tradeSecrets ? " With respect to trade secrets, these obligations continue for as long as the information remains a trade secret under applicable law." : ""}`;
const residualsText =
  'Either party may use for any purpose the Residuals resulting from access to Confidential Information. "Residuals" means information retained in the unaided memory of the Recipient\'s personnel.';
const noLicense = "Nothing in this Agreement grants the Recipient any license or other right in the Discloser's Confidential Information.";
const noReverseEngineering = " The Recipient shall not reverse engineer, decompile or analyze the composition of any materials provided by the Discloser.";
const ontarioLaw = "This Agreement is governed by the laws of the Province of Ontario and the federal laws of Canada applicable therein.";

const h1Original: Clause[] = [
  ...ndaHead("a research collaboration on Halden's HLD-204 assay", "Corvid Therapeutics, Inc."),
  c("4", "Exclusions", "Confidential Information does not include information that is or becomes public through no fault of the Recipient, was known to the Recipient before disclosure, or is independently developed without use of the Discloser's information."),
  c("5", "Term", ndaTerm("two (2)")),
  c("6", "Residuals", residualsText),
  c("7", "Return of Materials", "On request, the Recipient shall promptly return or destroy the Discloser's Confidential Information."),
  c("8", "No License", noLicense),
  c("9", "Governing Law", "This Agreement is governed by the laws of the State of New York."),
  c("10", "Remedies", "The Discloser may seek injunctive relief for any breach of this Agreement in addition to any other remedy."),
];

const h1: Matter = {
  id: "halden-1-corvid",
  client: "halden",
  clientName: "Halden Bio",
  title: "Corvid Therapeutics mutual NDA",
  documentType: "NDA",
  counterparty: "Corvid Therapeutics",
  date: "2026-08-20",
  request: "Corvid sent their mutual NDA ahead of the partnership call on Thursday. Please mark it up.",
  lawyer: "Morgan Chen",
  lawyerChat: "Going forward, protect Halden's trade secrets for as long as they remain secret.",
  original: h1Original,
  lawyerFinal: finalOf(h1Original, {
    "5": ndaTermFinal("five (5)", true),
    "6": "[Reserved]",
    "9": ontarioLaw,
  }),
  decisions: [
    { id: "h1-term", clause: "5", assertion: f("confidentiality_years", "eq", 5), scope: "standing", note: "Halden's minimum is five years" },
    { id: "h1-trade", clause: "5", assertion: f("trade_secrets_indefinite", "eq", true), scope: "standing", note: "Trade secrets stay protected while they remain secret", explicit: true },
    { id: "h1-residuals", clause: "6", assertion: f("residuals", "eq", false), scope: "standing", note: "No residuals" },
    { id: "h1-law", clause: "9", assertion: f("governing_law", "eq", "Ontario"), scope: "standing", note: "Ontario law" },
  ],
};

const h2Original: Clause[] = [
  ...ndaHead("a sponsored research project in the Lakeshore University Centre for Cell Therapy", "The Governing Council of Lakeshore University"),
  c("4", "Exclusions", "Confidential Information does not include information that is publicly available, already known to the Recipient, received from a third party without restriction, or independently developed."),
  c("5", "Term", ndaTerm("three (3)")),
  c("6", "Publication", "Nothing in this Agreement restricts the University's right to publish research results, provided that the University removes the Discloser's Confidential Information from any publication."),
  c("7", "No License", noLicense),
  c("8", "Governing Law", ontarioLaw),
  c("9", "General", "This Agreement is the entire agreement of the parties regarding its subject matter."),
];

const h2: Matter = {
  id: "halden-2-lakeshore",
  client: "halden",
  clientName: "Halden Bio",
  title: "Lakeshore University NDA",
  documentType: "NDA",
  counterparty: "Lakeshore University",
  date: "2026-10-01",
  request: "Lakeshore University wants us to sign their NDA before the lab visit. Their tech transfer office says the 3-year term is university policy.",
  lawyer: "Morgan Chen",
  original: h2Original,
  lawyerFinal: finalOf(h2Original, {
    "5": ndaTermFinal("three (3)", true),
    "7": noLicense + noReverseEngineering,
  }),
  decisions: [
    { id: "h2-term", clause: "5", assertion: f("confidentiality_years", "eq", 3), scope: "deal", note: "The university's policy caps confidentiality at three years and Halden accepted it for this project" },
    { id: "h2-trade", clause: "5", assertion: f("trade_secrets_indefinite", "eq", true), scope: "standing", note: "Trade secrets stay protected while they remain secret" },
    {
      id: "h2-reverse",
      clause: "7",
      assertion: { kind: "phrase", label: "No reverse engineering of materials", pattern: "(?:shall|will|may)\\s+not\\s+(?:attempt\\s+to\\s+)?reverse[\\s-]+engineer", clauseHint: "licen[cs]e|materials", expect: true, example: noReverseEngineering.trim() },
      scope: "standing",
      note: "Halden ships samples and assay materials, so recipients may not reverse engineer them",
    },
  ],
};

const h3Original: Clause[] = [
  ...ndaHead("Meridian's services as contract research organization for Halden's Phase 1 trial", "Meridian Clinical Research LLC"),
  c("4", "Exclusions", "Confidential Information does not include information that is or becomes public through no fault of the Recipient or that the Recipient lawfully receives from a third party."),
  c("5", "Term", ndaTerm("three (3)")),
  c("6", "Residuals", residualsText),
  c("7", "No License", noLicense),
  c("8", "Governing Law", "This Agreement is governed by the laws of the State of Delaware."),
  c("9", "Remedies", "Each party may seek injunctive relief for a breach of this Agreement."),
];

const h3: Matter = {
  id: "halden-3-meridian",
  client: "halden",
  clientName: "Halden Bio",
  title: "Meridian CRO NDA",
  documentType: "NDA",
  counterparty: "Meridian Clinical Research",
  date: "2026-11-12",
  request: "Meridian CRO's NDA for the Phase 1 site selection. Can you turn this today?",
  lawyer: "Morgan Chen",
  original: h3Original,
  lawyerFinal: finalOf(h3Original, {
    "5": ndaTermFinal("five (5)", true),
    "6": "[Reserved]",
    "7": noLicense + noReverseEngineering,
    "8": ontarioLaw,
  }),
  decisions: [
    { id: "h3-term", clause: "5", assertion: f("confidentiality_years", "eq", 5), scope: "standing", note: "Halden's minimum is five years" },
    { id: "h3-trade", clause: "5", assertion: f("trade_secrets_indefinite", "eq", true), scope: "standing", note: "Trade secrets stay protected while they remain secret" },
    { id: "h3-residuals", clause: "6", assertion: f("residuals", "eq", false), scope: "standing", note: "No residuals" },
    { id: "h3-reverse", clause: "7", assertion: h2.decisions[2].assertion, scope: "standing", note: "No reverse engineering of materials" },
    { id: "h3-law", clause: "8", assertion: f("governing_law", "eq", "Ontario"), scope: "standing", note: "Ontario law" },
  ],
};

const h4Original: Clause[] = [
  ...ndaHead("a diagnostic partnership for Halden's biomarker panel", "Atlas Diagnostics Ltd."),
  c("4", "Exclusions", "Confidential Information does not include information that is or becomes public through no fault of the Recipient, was known to the Recipient before disclosure, or is independently developed."),
  c("5", "Term", ndaTerm("one (1)")),
  c("6", "Return of Materials", "Within thirty (30) days after a written request, the Recipient shall return or destroy the Discloser's Confidential Information."),
  c("7", "No License", noLicense),
  c("8", "Governing Law", ontarioLaw),
  c("9", "Remedies", "The Discloser may seek injunctive relief for any breach of this Agreement."),
];

const h4: Matter = {
  id: "halden-4-atlas",
  client: "halden",
  clientName: "Halden Bio",
  title: "Atlas Diagnostics NDA",
  documentType: "NDA",
  counterparty: "Atlas Diagnostics",
  date: "2026-12-03",
  request: "NDA from Atlas Diagnostics attached, standard review please.",
  lawyer: "Morgan Chen",
  original: h4Original,
  lawyerFinal: finalOf(h4Original, {
    "5": ndaTermFinal("five (5)", true),
    "7": noLicense + noReverseEngineering,
  }),
  decisions: [
    { id: "h4-term", clause: "5", assertion: f("confidentiality_years", "eq", 5), scope: "standing", note: "Halden's minimum is five years" },
    { id: "h4-trade", clause: "5", assertion: f("trade_secrets_indefinite", "eq", true), scope: "standing", note: "Trade secrets stay protected while they remain secret" },
    { id: "h4-reverse", clause: "7", assertion: h2.decisions[2].assertion, scope: "standing", note: "No reverse engineering of materials" },
  ],
};

// Quarry Robotics --------------------------------------------------------------

const safety = " Customer shall not modify, disable or bypass the Equipment's safety systems.";
const quarryCap = capMonths("twelve (12)");
const neitherConsequential = "Neither party shall be liable for any indirect, special, incidental or consequential damages, including lost profits, arising from this Agreement.";

const q1Original: Clause[] = [
  c("1", "Pilot", 'Quarry Robotics Inc. ("Supplier") shall deliver, install and operate four (4) autonomous mobile robots (the "Equipment") at Customer\'s Mississauga warehouse for the pilot.'),
  c("2", "Fees and Payment", "Customer shall pay the pilot fee in the order. Customer shall pay each undisputed invoice within thirty (30) days after receipt."),
  c("3", "Term", "The pilot runs for six (6) months from installation."),
  c("4", "Termination", "Customer may terminate this Agreement for convenience upon ten (10) days' written notice to Supplier. Either party may terminate for material breach not cured within thirty (30) days."),
  c("5", "Warranty", "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twenty-four (24) months after delivery."),
  c("6", "Customer Obligations", "Customer shall give Supplier reasonable access to the facility and maintain a safe working environment."),
  c("7", "Indemnification", "Supplier shall defend, indemnify and hold harmless Customer from any third party claim for bodily injury or property damage caused by the Equipment."),
  c("8.1", "Limitation of Liability", "Supplier's liability under this Agreement shall be unlimited."),
  c("8.2", "Damages", "Supplier is liable for direct and indirect damages arising from any defect in the Equipment."),
  c("9", "Governing Law", ontarioLaw),
];

const q1: Matter = {
  id: "quarry-1-granite",
  client: "quarry",
  clientName: "Quarry Robotics",
  title: "Granite Foods pilot agreement",
  documentType: "Pilot Agreement",
  counterparty: "Granite Foods",
  date: "2026-08-28",
  request: "Granite Foods sent their pilot agreement for the Mississauga warehouse. We need to protect our warranty exposure.",
  lawyer: "Dana Okafor",
  original: q1Original,
  lawyerFinal: finalOf(q1Original, {
    "4": "Customer may terminate this Agreement for convenience upon sixty (60) days' written notice to Supplier. Either party may terminate for material breach not cured within thirty (30) days.",
    "5": "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twelve (12) months after delivery.",
    "8.1": quarryCap,
    "8.2": neitherConsequential,
  }),
  decisions: [
    { id: "q1-warranty", clause: "5", assertion: f("warranty_months", "eq", 12), scope: "standing", note: "Quarry's warranty is twelve months" },
    { id: "q1-consequential", clause: "8.2", assertion: f("consequential_excluded", "eq", true), scope: "standing", note: "Mutual exclusion of consequential damages" },
    { id: "q1-termination", clause: "4", assertion: f("termination_convenience_days", "eq", 60), scope: "standing", note: "Sixty days' notice to terminate for convenience" },
    { id: "q1-cap", clause: "8.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Quarry caps liability at twelve months of fees" },
  ],
};

const q2Original: Clause[] = [
  c("1", "Purchase", 'Brightline Logistics Ltd. ("Customer") agrees to purchase twelve (12) autonomous mobile robots (the "Equipment") from Quarry Robotics Inc. ("Supplier").'),
  c("2", "Payment", "Customer shall pay each undisputed invoice within ninety (90) days after receipt."),
  c("3", "Delivery", "Supplier shall deliver the Equipment to Customer's Brampton distribution centre by the dates in the order."),
  c("4", "Termination", "Customer may terminate any undelivered order for convenience upon thirty (30) days' written notice."),
  c("5", "Warranty", "Supplier warrants that the Equipment will be free from defects in materials and workmanship for eighteen (18) months after delivery."),
  c("6", "Indemnification", "Supplier shall defend, indemnify and hold harmless Customer from any third party claim arising from the Equipment."),
  c("7.1", "Limitation of Liability", "Supplier's aggregate liability under this Agreement shall not be limited."),
  c("7.2", "Damages", "Supplier is responsible for all losses arising from late delivery, including Customer's lost profits."),
  c("8", "Governing Law", ontarioLaw),
];

const q2: Matter = {
  id: "quarry-2-brightline",
  client: "quarry",
  clientName: "Quarry Robotics",
  title: "Brightline Logistics purchase agreement",
  documentType: "Purchase Agreement",
  counterparty: "Brightline Logistics",
  date: "2026-10-08",
  request: "Brightline's purchase agreement for 12 units is attached. Their payment terms are long, which hurts our cash flow.",
  lawyer: "Dana Okafor",
  original: q2Original,
  lawyerFinal: finalOf(q2Original, {
    "2": "Customer shall pay each undisputed invoice within thirty (30) days after receipt.",
    "4": "Customer may terminate any undelivered order for convenience upon sixty (60) days' written notice.",
    "5": "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twelve (12) months after delivery.",
    "7.1": quarryCap,
    "7.2": neitherConsequential,
  }),
  decisions: [
    { id: "q2-payment", clause: "2", assertion: f("payment_days", "eq", 30), scope: "standing", note: "Quarry needs payment within thirty days" },
    { id: "q2-termination", clause: "4", assertion: f("termination_convenience_days", "eq", 60), scope: "standing", note: "Sixty days' notice to terminate for convenience" },
    { id: "q2-warranty", clause: "5", assertion: f("warranty_months", "eq", 12), scope: "standing", note: "Quarry's warranty is twelve months" },
    { id: "q2-cap", clause: "7.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Quarry caps liability at twelve months of fees" },
    { id: "q2-consequential", clause: "7.2", assertion: f("consequential_excluded", "eq", true), scope: "standing", note: "Mutual exclusion of consequential damages" },
  ],
};

const q3Original: Clause[] = [
  c("1", "Pilot", 'Quarry Robotics Inc. ("Supplier") shall deploy two (2) autonomous mobile robots (the "Equipment") at Customer\'s Oakville fulfilment centre for a pilot.'),
  c("2", "Fees and Payment", "Customer shall pay the pilot fee within sixty (60) days after receipt of Supplier's invoice."),
  c("3", "Term", "The pilot runs for three (3) months from installation."),
  c("4", "Termination", "Customer may terminate this Agreement for convenience upon fifteen (15) days' written notice."),
  c("5", "Warranty", "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twenty-four (24) months after delivery."),
  c("6", "Customer Obligations", "Customer shall provide trained staff to work alongside the Equipment and shall follow Supplier's operating instructions."),
  c("7.1", "Limitation of Liability", "Supplier's liability under this Agreement shall be unlimited."),
  c("7.2", "Damages", "Supplier shall be liable for any damages arising from the Equipment, including indirect and consequential damages."),
  c("8", "Governing Law", ontarioLaw),
];

const q3: Matter = {
  id: "quarry-3-summit",
  client: "quarry",
  clientName: "Quarry Robotics",
  title: "Summit Pharmacy pilot agreement",
  documentType: "Pilot Agreement",
  counterparty: "Summit Pharmacy",
  date: "2026-11-18",
  request: "Summit Pharmacy pilot agreement attached. It's a short 3-month pilot, so we're flexible on termination.",
  lawyer: "Dana Okafor",
  original: q3Original,
  lawyerFinal: finalOf(q3Original, {
    "2": "Customer shall pay the pilot fee within thirty (30) days after receipt of Supplier's invoice.",
    "4": "Customer may terminate this Agreement for convenience upon thirty (30) days' written notice.",
    "5": "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twelve (12) months after delivery.",
    "6": `Customer shall provide trained staff to work alongside the Equipment and shall follow Supplier's operating instructions.${safety}`,
    "7.1": quarryCap,
    "7.2": neitherConsequential,
  }),
  decisions: [
    { id: "q3-payment", clause: "2", assertion: f("payment_days", "eq", 30), scope: "standing", note: "Quarry needs payment within thirty days" },
    { id: "q3-termination", clause: "4", assertion: f("termination_convenience_days", "eq", 30), scope: "deal", note: "A three month pilot, so Quarry agreed to thirty days for this deal" },
    { id: "q3-warranty", clause: "5", assertion: f("warranty_months", "eq", 12), scope: "standing", note: "Quarry's warranty is twelve months" },
    {
      id: "q3-safety",
      clause: "6",
      assertion: { kind: "phrase", label: "Customer may not modify the robots' safety systems", pattern: "(?:not|never)\\s+(?:modify|alter|disable|bypass|tamper)[^.]{0,60}safety", clauseHint: "customer obligations|obligations", expect: true, example: safety.trim() },
      scope: "standing",
      note: "Customers may not modify, disable or bypass safety systems",
    },
    { id: "q3-cap", clause: "7.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Quarry caps liability at twelve months of fees" },
    { id: "q3-consequential", clause: "7.2", assertion: f("consequential_excluded", "eq", true), scope: "standing", note: "Mutual exclusion of consequential damages" },
  ],
};

const q4Original: Clause[] = [
  c("1", "Purchase", 'Pioneer Grocers Inc. ("Customer") agrees to purchase six (6) autonomous mobile robots (the "Equipment") from Quarry Robotics Inc. ("Supplier") for its Guelph distribution centre.'),
  c("2", "Payment", "Customer shall pay each invoice within forty-five (45) days after receipt."),
  c("3", "Delivery and Installation", "Supplier shall deliver and install the Equipment in accordance with the schedule in the order."),
  c("4", "Termination", "Customer may terminate this Agreement for convenience upon twenty (20) days' written notice."),
  c("5", "Warranty", "Supplier warrants that the Equipment will be free from defects in materials and workmanship for thirty-six (36) months after installation."),
  c("6", "Customer Obligations", "Customer shall keep the operating area clear of obstructions and give Supplier access for maintenance."),
  c("7.1", "Limitation of Liability", "Supplier's liability under this Agreement shall be unlimited."),
  c("7.2", "Damages", "Supplier shall reimburse Customer for any losses caused by Equipment downtime, including lost sales."),
  c("8", "Governing Law", ontarioLaw),
];

const q4: Matter = {
  id: "quarry-4-pioneer",
  client: "quarry",
  clientName: "Quarry Robotics",
  title: "Pioneer Grocers purchase agreement",
  documentType: "Purchase Agreement",
  counterparty: "Pioneer Grocers",
  date: "2026-12-10",
  request: "Pioneer Grocers purchase agreement for the Guelph DC. Standard positions please.",
  lawyer: "Dana Okafor",
  original: q4Original,
  lawyerFinal: finalOf(q4Original, {
    "2": "Customer shall pay each invoice within thirty (30) days after receipt.",
    "4": "Customer may terminate this Agreement for convenience upon sixty (60) days' written notice.",
    "5": "Supplier warrants that the Equipment will be free from defects in materials and workmanship for twelve (12) months after installation.",
    "6": `Customer shall keep the operating area clear of obstructions and give Supplier access for maintenance.${safety}`,
    "7.1": quarryCap,
    "7.2": neitherConsequential,
  }),
  decisions: [
    { id: "q4-payment", clause: "2", assertion: f("payment_days", "eq", 30), scope: "standing", note: "Quarry needs payment within thirty days" },
    { id: "q4-termination", clause: "4", assertion: f("termination_convenience_days", "eq", 60), scope: "standing", note: "Sixty days' notice to terminate for convenience" },
    { id: "q4-warranty", clause: "5", assertion: f("warranty_months", "eq", 12), scope: "standing", note: "Quarry's warranty is twelve months" },
    { id: "q4-safety", clause: "6", assertion: q3.decisions[3].assertion, scope: "standing", note: "Customers may not modify safety systems" },
    { id: "q4-cap", clause: "7.1", assertion: f("liability_cap_months", "eq", 12), scope: "standing", note: "Quarry caps liability at twelve months of fees" },
    { id: "q4-consequential", clause: "7.2", assertion: f("consequential_excluded", "eq", true), scope: "standing", note: "Mutual exclusion of consequential damages" },
  ],
};

export const CLIENTS: Client[] = [northstar, halden, quarry];
export const MATTERS: Matter[] = [n1, n2, n3, n4, h1, h2, h3, h4, q1, q2, q3, q4];

export function buildDataset(generatedAt = new Date().toISOString()): Dataset {
  return { version: "1", generatedAt, clients: CLIENTS, matters: MATTERS };
}

export function clientById(id: string): Client {
  const cl = CLIENTS.find((x) => x.id === id);
  if (!cl) throw new Error(`no client ${id}`);
  return cl;
}

export type { Decision, MemoryItem };
