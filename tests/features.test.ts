import { describe, expect, it } from "vitest";
import { FEATURE_BY_KEY, extractFromDocument, evaluateAssertion } from "../src/core/features";
import { numberMismatches, parseNumberWord, spelled } from "../src/core/text";
import type { Clause } from "../src/core/types";

const x = (key: string, text: string) => FEATURE_BY_KEY[key].extract(text);

describe("number words", () => {
  it("parses words and digits", () => {
    expect(parseNumberWord("twelve")).toBe(12);
    expect(parseNumberWord("forty-five")).toBe(45);
    expect(parseNumberWord("one hundred eighty")).toBe(180);
    expect(parseNumberWord("24")).toBe(24);
    expect(parseNumberWord("dozen")).toBeNull();
  });
  it("spells numbers the contract way", () => {
    expect(spelled(12)).toBe("twelve (12)");
    expect(spelled(45)).toBe("forty-five (45)");
    expect(spelled(180)).toBe("one hundred eighty (180)");
  });
  it("finds word and digit mismatches", () => {
    expect(numberMismatches("within thirty (60) days and twelve (12) months")).toEqual([{ text: "thirty (60)", word: 30, digits: 60 }]);
    expect(numberMismatches("forty-five (45) days")).toEqual([]);
  });
});

describe("liability cap", () => {
  const cases: [string, number | string | null][] = [
    ["Each party's aggregate liability under this Agreement shall be unlimited.", "unlimited"],
    ["Each party's aggregate liability under this Agreement shall not exceed the fees paid in the preceding twelve (12) months.", 12],
    ["Each party's total liability shall be limited to the fees paid or payable by Customer in the six (6) months immediately preceding the event giving rise to the claim.", 6],
    ["Liability is capped at 12 months of fees.", 12],
    ["In no event shall either party's aggregate liability exceed an amount equal to twelve (12) months' fees.", 12],
    ["The aggregate liability of each party shall not exceed the amounts paid by Customer during the twelve (12) month period preceding the claim.", 12],
    ["Neither party's liability will exceed the fees paid in the 12 months before the claim.", 12],
    ["Each party's aggregate liability shall not exceed the fees paid in the prior year.", 12],
    ["Neither party shall be liable for any indirect or consequential damages.", null],
  ];
  for (const [text, want] of cases) {
    it(`reads ${String(want)} from: ${text.slice(0, 70)}`, () => expect(x("liability_cap_months", text)).toBe(want));
  }

  it("keeps the data breach super cap separate from the general cap", () => {
    const t =
      "Each party's aggregate liability shall not exceed the fees paid in the preceding twelve (12) months, except that for claims arising from a Security Incident, liability shall not exceed the fees paid in the preceding twenty-four (24) months.";
    expect(x("liability_cap_months", t)).toBe(12);
    expect(x("data_breach_cap_months", t)).toBe(24);
  });

  it("does not read a carve out as a breach cap", () => {
    const t =
      "Except for breach of its data protection obligations, each party's aggregate liability shall not exceed the fees paid in the preceding twelve (12) months.";
    expect(x("liability_cap_months", t)).toBe(12);
    expect(x("data_breach_cap_months", t)).toBeNull();
  });
});

describe("renewal", () => {
  it("detects automatic renewal and its notice period", () => {
    const t = "This Agreement renews automatically for successive one (1) year terms unless either party gives ninety (90) days' written notice of non-renewal.";
    expect(x("auto_renewal", t)).toBe(true);
    expect(x("renewal_notice_days", t)).toBe(90);
  });
  const optIn = [
    "This Agreement may be renewed only by the written agreement of both parties.",
    "Any renewal shall require the mutual written agreement of the parties.",
    "The Agreement will not renew automatically; renewal requires written opt-in by Customer.",
    "Thereafter, this Agreement may be renewed for additional one-year terms upon mutual written agreement.",
    "Upon expiration of the Initial Term, this Agreement shall renew for successive one-year terms only upon Customer's written opt-in.",
    "There is no automatic renewal.",
    "This Agreement will not be renewed automatically and may be extended only by a signed written amendment.",
  ];
  for (const t of optIn) it(`reads opt-in from: ${t.slice(0, 70)}`, () => expect(x("auto_renewal", t)).toBe(false));

  const windows = [
    "The parties will meet to discuss any renewal during the thirty (30) days before the end of the then-current term.",
    "No later than thirty (30) days before the end of the Term, the parties shall discuss whether to renew.",
    "The parties will have a 30-day renewal discussion window before expiry.",
    "Before the term ends, the parties shall have a thirty (30) day period to discuss renewal.",
  ];
  for (const t of windows) it(`reads a 30 day discussion window from: ${t.slice(0, 70)}`, () => expect(x("renewal_discussion_days", t)).toBe(30));

  it("does not read the notice period as a discussion window", () => {
    expect(x("renewal_discussion_days", "Renews automatically unless either party gives ninety (90) days' notice.")).toBeNull();
  });
});

describe("payment and interest", () => {
  it.each([
    ["Customer shall pay each invoice within sixty (60) days after receipt.", 60],
    ["Invoices are due thirty (30) days from the invoice date.", 30],
    ["All fees are payable net 45.", 45],
    ["Customer will pay all undisputed amounts within 30 days of the date of the invoice.", 30],
  ])("payment days in %s", (t, want) => expect(x("payment_days", t)).toBe(want));

  it.each([
    ["Late payments accrue interest at one percent (1%) per month.", 1],
    ["Overdue amounts bear interest at 1.5% per month or the maximum rate permitted by law, if less.", 1.5],
    ["Past due amounts accrue interest at one and one-half percent per month.", 1.5],
    ["Customer shall pay each invoice within thirty (30) days.", null],
  ])("late interest in %s", (t, want) => expect(x("late_interest_pct", t)).toBe(want));
});

describe("termination, law, indemnity", () => {
  it("reads termination for convenience notice", () => {
    expect(x("termination_convenience_days", "Customer may terminate this Agreement for convenience upon fifteen (15) days' written notice to Provider.")).toBe(15);
    expect(x("termination_convenience_days", "Either party may terminate this Agreement without cause on not less than sixty (60) days' notice.")).toBe(60);
    expect(x("termination_convenience_days", "Either party may terminate for material breach not cured within thirty (30) days.")).toBeNull();
  });
  it.each([
    ["This Agreement is governed by the laws of the State of Illinois, without regard to its conflict of laws principles.", "Illinois"],
    ["This Agreement shall be governed by and construed in accordance with the laws of the State of New York.", "New York"],
    ["This Agreement is governed by the laws of the Province of Ontario and the federal laws of Canada applicable therein.", "Ontario"],
    ["Governed by the laws of England and Wales.", "England and Wales"],
    ["This Agreement will be governed by the laws in force in British Columbia.", "British Columbia"],
  ])("governing law in %s", (t, want) => expect(x("governing_law", t)).toBe(want));
  it("tells mutual from one way indemnities", () => {
    expect(x("indemnity_mutual", "Provider shall defend, indemnify and hold harmless Customer from third party claims.")).toBe(false);
    expect(x("indemnity_mutual", "Each party shall defend, indemnify and hold harmless the other party from third party claims.")).toBe(true);
  });
});

describe("NDA terms", () => {
  it("reads confidentiality years", () => {
    expect(x("confidentiality_years", "The obligations in this Section continue for two (2) years after the date of disclosure.")).toBe(2);
    expect(x("confidentiality_years", "These obligations survive for a period of five (5) years following termination of this Agreement.")).toBe(5);
    expect(x("confidentiality_years", "Trade secrets shall be protected for so long as they remain trade secrets.")).toBeNull();
  });
  it("reads trade secret protection", () => {
    expect(x("trade_secrets_indefinite", "Trade secrets shall be protected for so long as they remain trade secrets under applicable law.")).toBe(true);
    expect(x("trade_secrets_indefinite", "With respect to any trade secret, the obligations continue until such information no longer qualifies as a trade secret.")).toBe(true);
    expect(x("trade_secrets_indefinite", "The obligations continue for five (5) years.")).toBe(false);
  });
  it("reads residuals", () => {
    expect(x("residuals", "Either party may use Residuals for any purpose. Residuals means information retained in the unaided memory of personnel.")).toBe(true);
    expect(x("residuals", "[Reserved]")).toBe(false);
    expect(x("residuals", "Neither party is granted any right to use residuals.")).toBe(false);
    expect(x("residuals", "Nothing in this Agreement permits either party to use residuals.")).toBe(false);
  });
});

describe("warranty, damages, data", () => {
  it("reads warranty months", () => {
    expect(x("warranty_months", "Provider warrants that the Equipment will be free from defects in materials and workmanship for twenty-four (24) months after delivery.")).toBe(24);
    expect(x("warranty_months", "The warranty period is twelve (12) months from installation.")).toBe(12);
  });
  it("reads a mutual consequential damages exclusion", () => {
    expect(x("consequential_excluded", "In no event shall either party be liable for any indirect, special or consequential damages.")).toBe(true);
    expect(x("consequential_excluded", "Neither party will be liable for lost profits or consequential damages.")).toBe(true);
    expect(x("consequential_excluded", "Customer shall not be liable for consequential damages.")).toBe(false);
    expect(x("consequential_excluded", "Each party's aggregate liability shall be unlimited.")).toBe(false);
  });
  it("reads data use limits", () => {
    expect(x("data_use_restricted", "Provider may use Customer Data to improve and develop its products and services.")).toBe(false);
    expect(x("data_use_restricted", "Provider shall use Customer Data solely to provide the Services to Customer.")).toBe(true);
    expect(x("data_use_restricted", "Provider will not use Customer Data for any other purpose.")).toBe(true);
  });
});

describe("document level evaluation", () => {
  const doc: Clause[] = [
    { id: "3", heading: "Term and Renewal", text: "This Agreement renews automatically for successive one (1) year terms." },
    { id: "4", heading: "Termination", text: "Either party may terminate for material breach." },
    { id: "5", heading: "Confidentiality", text: "Obligations continue for three (3) years after disclosure." },
    { id: "5.2", heading: "Trade Secrets", text: "Trade secrets are protected for as long as they remain trade secrets." },
  ];
  it("finds a feature in the clause it applies to", () => {
    expect(extractFromDocument(doc, "auto_renewal")).toEqual({ value: true, clause: "3" });
  });
  it("treats presence features as true if any clause has the wording, and false when none does", () => {
    expect(extractFromDocument(doc, "trade_secrets_indefinite").value).toBe(true);
    expect(extractFromDocument(doc, "residuals").value).toBe(false);
    expect(evaluateAssertion(doc, { kind: "feature", feature: "residuals", op: "eq", value: false }).pass).toBe(true);
  });
  it("evaluates feature and phrase assertions", () => {
    expect(evaluateAssertion(doc, { kind: "feature", feature: "confidentiality_years", op: "gte", value: 5 }).pass).toBe(false);
    expect(evaluateAssertion(doc, { kind: "feature", feature: "confidentiality_years", op: "gte", value: 3 }).pass).toBe(true);
    expect(evaluateAssertion(doc, { kind: "phrase", label: "Material breach termination", pattern: "material\\s+breach", expect: true }).pass).toBe(true);
    expect(evaluateAssertion(doc, { kind: "phrase", label: "Residuals", pattern: "residual", expect: false }).pass).toBe(true);
  });
});
