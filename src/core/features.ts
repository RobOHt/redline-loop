// Deterministic feature extractors.
//
// Each extractor reads one commercial term out of a clause, the way a reviewer
// skims for it: the liability cap in months of fees, whether the term renews
// automatically, payment days, governing law, and so on. The markup audit, the
// comparison with the lawyer's final and the regression tests all run on these
// values, so most of a client playbook becomes executable without an LLM in the
// loop. The patterns are written for paraphrase rather than for one template,
// and tests/features.test.ts holds the phrasings they must handle.

import type { Assertion, Clause, FeatureValue } from "./types";
import { QUANTITY, countGroups, quantityValue, sentences } from "./text";

export interface FeatureDef {
  key: string;
  label: string;
  /** Does this clause talk about the term at all? */
  appliesTo: (c: Clause) => boolean;
  /** Value found in the clause text, or null when the clause does not state it. */
  extract: (text: string) => FeatureValue | null;
  format: (v: FeatureValue | null) => string;
  /**
   * Presence features return false when the wording is absent. Across a document
   * they are true if any applicable clause has the wording.
   */
  presence?: boolean;
}

const head = (c: Clause, pattern: RegExp) => pattern.test(c.heading);
const body = (c: Clause, pattern: RegExp) => pattern.test(c.text);

const days = (v: FeatureValue | null) => (v === null ? "not stated" : `${v} days`);
const months = (v: FeatureValue | null) => (v === null ? "not stated" : `${v} months`);
const yesNo = (yes: string, no: string) => (v: FeatureValue | null) => (v === null ? "not stated" : v ? yes : no);

/**
 * First quantity found by any of the patterns, each written around the
 * placeholder Q where the number goes.
 */
export function firstQuantity(text: string, patterns: string[]): number | null {
  for (const p of patterns) {
    const [before, ...rest] = p.split("Q");
    const source = before + QUANTITY + rest.join("Q");
    const m = text.match(new RegExp(source, "i"));
    if (m) {
      const v = quantityValue(m, countGroups(before) + 1);
      if (v !== null) return v;
    }
  }
  return null;
}

/** Split a liability clause into the pieces a cap can sit in. */
function liabilityPieces(text: string): string[] {
  return sentences(text)
    .flatMap((s) => s.split(/;\s+|,\s+(?=(?:except\s+that|provided\s+(?:that|however)|save\s+that|but\s+(?:for|with\s+respect\s+to)))/i))
    .map((s) => s.trim())
    .filter(Boolean);
}

const BREACH_CAP =
  /(?:for|with\s+respect\s+to|arising\s+(?:from|out\s+of|under)|in\s+connection\s+with|relating\s+to)\s+(?:any\s+|a\s+|the\s+|all\s+)?(?:claims?\s+|liability\s+|losses\s+)?(?:arising\s+(?:from|out\s+of|under)\s+|relating\s+to\s+)?(?:any\s+|a\s+|the\s+)?(?:data\s+breach|security\s+(?:incident|breach)|personal\s+data\s+breach|breach\s+of\s+(?:its\s+|their\s+|either\s+party's\s+)?(?:data\s+protection|security|privacy)|unauthori[sz]ed\s+(?:access|disclosure))/i;

function isBreachPiece(s: string): boolean {
  // "Except for breach of X, liability shall not exceed..." carves X out of the
  // general cap; "except that for breach of X, liability shall not exceed..." is a
  // separate cap for X.
  if (/^(?:except\s+(?:for|with\s+respect\s+to|in\s+the\s+case\s+of)|excluding|other\s+than|save\s+for|subject\s+to)\b/i.test(s)) return false;
  return BREACH_CAP.test(s);
}

function liabilityCap(text: string, breachOnly: boolean): FeatureValue | null {
  for (const s of liabilityPieces(text)) {
    if (!/liabil|liable|exceed|cap/i.test(s)) continue;
    if (isBreachPiece(s) !== breachOnly) continue;
    if (/consequential|indirect|special|incidental|punitive|lost\s+profits/i.test(s) && !/exceed|limited\s+to/i.test(s)) continue;
    const capWords = /exceed|limited\s+to|capped|\bcap\b|no\s+more\s+than|not\s+more\s+than|maximum|greater\s+than|in\s+excess\s+of/i;
    const m = firstQuantity(s, [
      "(?:paid|payable)[^.;]{0,80}?(?:preceding|prior|previous|before|during)[^.;]{0,30}?Q\\s*-?\\s*(?:calendar\\s+)?months?",
      "Q\\s*(?:calendar\\s+)?months?(?:['’]\\s*|\\s+(?:of|worth\\s+of)\\s+(?:the\\s+)?)(?:total\\s+|subscription\\s+|aggregate\\s+)?(?:fees|amounts|charges)",
      "(?:preceding|prior|previous|last)\\s+Q\\s*-?\\s*(?:calendar\\s+)?months?",
      "Q\\s*-?\\s*(?:calendar\\s+)?months?\\s+(?:period\\s+)?(?:immediately\\s+)?(?:preceding|prior|before)",
      "Q\\s*-?\\s*(?:calendar\\s+)?months?\\s+period",
    ]);
    if (m !== null && capWords.test(s)) return m;
    if (capWords.test(s) && /(?:paid|payable)[^.;]{0,80}?(?:preceding|prior|previous|last)\s+(?:one\s+\(1\)\s+|1\s+)?(?:contract\s+)?year|annual\s+fees|one\s+\(1\)\s+times\s+the\s+annual/i.test(s)) {
      return 12;
    }
    if (/\bunlimited\b|shall\s+not\s+be\s+(?:limited|capped)|without\s+(?:any\s+)?(?:limit|cap)\b|no\s+(?:limit|cap)\s+(?:on|to)/i.test(s)) {
      return "unlimited";
    }
  }
  return null;
}

function autoRenewal(text: string): boolean | null {
  const t = text.replace(/\s+/g, " ");
  const negative = [
    /(?:will|shall|does|do|may)\s+not\s+(?:automatically\s+)?(?:renew|be\s+renewed|extend)(?:\s+automatically)?/i,
    /(?:no|without)\s+automatic\s+renewal/i,
    /not\s+(?:be\s+)?(?:renew(?:ed)?|extend(?:ed)?)\s+automatically/i,
    /renew(?:al|ed|s)?[^.;]{0,80}?(?:only|solely)\s+(?:upon|by|with|through|if|on|after)\s+(?:a\s+|the\s+|its\s+)?(?:mutual\s+|signed\s+|express\s+|prior\s+|customer's\s+|client's\s+)*written/i,
    /(?:only|solely)\s+(?:upon|by|with|through|if|on)\s+(?:a\s+|the\s+)?(?:mutual\s+|signed\s+|express\s+)*written\s+(?:agreement|amendment|consent|election|opt)[^.;]{0,60}?renew/i,
    /renew(?:al|ed|s)?[^.;]{0,80}?(?:upon|by|with|through|subject\s+to)\s+(?:the\s+|a\s+)?(?:mutual\s+|signed\s+|express\s+|prior\s+)*written\s+(?:agreement|amendment|consent|election|opt|confirmation|notice\s+of\s+renewal)/i,
    /written\s+opt-?in/i,
    /(?:any|each)\s+renewal\s+(?:term\s+)?(?:requires|shall\s+require|will\s+require|must\s+be\s+(?:agreed|confirmed))[^.;]{0,40}?writ/i,
    /renew(?:al)?s?\s+(?:require|requires)\s+(?:the\s+)?(?:mutual\s+)?written/i,
    /may\s+(?:only\s+)?be\s+(?:renewed|extended)\s+(?:only\s+)?(?:by|upon|through)\s+(?:the\s+)?(?:mutual\s+)?written/i,
    /(?:shall|will)\s+expire\s+at\s+the\s+end\s+of\s+the\s+(?:initial\s+|then-current\s+)?term\s+unless[^.;]{0,60}?writ/i,
  ];
  if (negative.some((p) => p.test(t))) return false;
  const positive = [
    /(?:renew|extend)s?\s+automatically/i,
    /automatically\s+(?:renew|extend|be\s+renewed|be\s+extended)/i,
    /(?:shall|will)\s+(?:be\s+)?(?:renew(?:ed)?|extend(?:ed)?)\s+for\s+(?:successive|additional|consecutive|further)/i,
    /auto-?renew/i,
    /(?:renews|extends)\s+for\s+(?:successive|additional|consecutive)/i,
  ];
  if (positive.some((p) => p.test(t))) return true;
  return null;
}

export function normalizeJurisdiction(raw: string): string {
  const s = raw.trim().replace(/\s+/g, " ");
  const known = [
    "New York", "Delaware", "California", "Illinois", "Texas", "Ontario", "British Columbia", "Massachusetts",
    "Washington", "Quebec", "Alberta", "Nevada", "Colorado", "Florida", "Georgia", "New Jersey",
  ];
  if (/^england/i.test(s)) return "England and Wales";
  for (const k of known) if (s.toLowerCase().startsWith(k.toLowerCase())) return k;
  return s;
}

function governingLaw(text: string): string | null {
  const m = text.match(
    /(?:[Gg]overned\s+(?:by|exclusively\s+by)|[Cc]onstrued\s+in\s+accordance\s+with|[Ss]ubject\s+to)[^.;]{0,80}?[Ll]aws?\s+(?:in\s+force\s+in\s+|of\s+)(?:[Tt]he\s+)?(?:[Ss]tate\s+of\s+|[Pp]rovince\s+of\s+|[Cc]ommonwealth\s+of\s+)?((?:[A-Z][a-z]+)(?:\s+(?:and\s+)?[A-Z][a-z]+)?)/,
  );
  if (!m) return null;
  return normalizeJurisdiction(m[1]);
}

function indemnityMutual(text: string): boolean | null {
  if (
    /each\s+party\s+(?:shall|will|agrees\s+to)\s+(?:defend[, ]+)?(?:indemnify|hold\s+harmless)|the\s+parties\s+(?:shall|will)\s+(?:mutually\s+)?indemnify|mutual(?:ly)?\s+indemnif|indemnify\s+(?:and\s+hold\s+harmless\s+)?the\s+other\s+party/i.test(
      text,
    )
  ) {
    return true;
  }
  if (/\b(?:shall|will|agrees\s+to)\s+(?:defend[, ]+)?(?:indemnify|hold\s+harmless)/i.test(text)) return false;
  return null;
}

function consequentialExcluded(text: string): boolean {
  const sents = sentences(text).filter((s) => /consequential|indirect|special|incidental|punitive|lost\s+profits/i.test(s));
  return sents.some((s) =>
    /(?:neither|either|no)\s+party|in\s+no\s+event\s+(?:shall|will)\s+(?:either|any)\s+party|each\s+party\s+(?:waives|disclaims)|the\s+parties\s+(?:shall\s+not|will\s+not|waive)|(?:neither|either)\s+(?:the\s+)?[A-Z][a-z]+\s+(?:nor|or)\s+(?:the\s+)?[A-Z][a-z]+/i.test(s),
  );
}

function dataUseRestricted(text: string): boolean | null {
  if (!/data/i.test(text)) return null;
  const permits =
    /(?:may|is\s+permitted\s+to|has\s+the\s+right\s+to|reserves\s+the\s+right\s+to)\s+(?:collect\s+and\s+)?(?:use|retain|exploit)[^.;]{0,140}?(?:improv|train|develop|enhanc|benchmark|analy[sz]|any\s+(?:lawful\s+)?purpose|its\s+other\s+(?:products|services))/i;
  if (permits.test(text)) return false;
  if (/(?:solely|only|exclusively)\s+(?:to|for\s+the\s+purposes?\s+of|as\s+(?:necessary|required)\s+to|in\s+order\s+to)\s+(?:provide|provid|perform|deliver|render|support)/i.test(text)) return true;
  if (/(?:shall|will)\s+not\s+use[^.;]{0,80}?(?:for\s+any\s+(?:other\s+)?purpose|to\s+(?:train|improve|develop))/i.test(text)) return true;
  return null;
}

function residualsPresent(text: string): boolean {
  const t = text.trim();
  if (t === "" || /^\[?\s*(?:reserved|intentionally\s+(?:omitted|deleted|left\s+blank))\s*\]?\.?$/i.test(t)) return false;
  const negations = [
    /(?:no|neither\s+party\s+(?:is\s+granted|has|shall\s+have|will\s+have)\s+any)\s+(?:right\s+(?:to\s+(?:use\s+)?)?)?residuals?/i,
    /nothing\s+in\s+this\s+agreement[^.;]{0,100}?residual/i,
    /residuals?\s+(?:clause|right)s?\s+(?:shall\s+not|does\s+not|do\s+not|will\s+not)\s+apply/i,
    /(?:shall|will)\s+not\s+(?:be\s+permitted\s+to\s+|be\s+entitled\s+to\s+)?(?:use|rely\s+on)\s+(?:any\s+)?(?:residuals|information\s+retained\s+in\s+(?:its\s+)?(?:unaided\s+)?memory)/i,
  ];
  if (negations.some((p) => p.test(t))) return false;
  return /residual|unaided\s+memor|retained\s+in\s+(?:the\s+)?(?:unaided\s+)?memor/i.test(t);
}

export const FEATURES: FeatureDef[] = [
  {
    key: "liability_cap_months",
    label: "Liability cap",
    appliesTo: (c) => head(c, /liabil/i) || body(c, /aggregate\s+liability|total\s+liability|liability[^.]{0,60}exceed/i),
    extract: (t) => liabilityCap(t, false),
    format: (v) => (v === null ? "not stated" : v === "unlimited" ? "unlimited" : `${v} months of fees`),
  },
  {
    key: "data_breach_cap_months",
    label: "Data breach cap",
    appliesTo: (c) => head(c, /liabil/i) || body(c, BREACH_CAP),
    extract: (t) => liabilityCap(t, true),
    format: (v) => (v === null ? "none" : v === "unlimited" ? "unlimited" : `${v} months of fees`),
  },
  {
    key: "consequential_excluded",
    label: "Mutual exclusion of consequential damages",
    appliesTo: (c) => head(c, /liabil|damages/i) || body(c, /consequential/i),
    extract: consequentialExcluded,
    format: yesNo("excluded for both parties", "not excluded"),
    presence: true,
  },
  {
    key: "auto_renewal",
    label: "Automatic renewal",
    appliesTo: (c) => head(c, /\bterm\b|renew/i) || body(c, /renew/i),
    extract: autoRenewal,
    format: yesNo("renews automatically", "renews only by written agreement"),
  },
  {
    key: "renewal_notice_days",
    label: "Non-renewal notice",
    appliesTo: (c) => head(c, /\bterm\b|renew/i) || body(c, /renew/i),
    extract: (t) =>
      firstQuantity(t, [
        "(?:unless|if)\\s+(?:either|a|one|the\\s+other)\\s+party\\s+(?:gives|provides|delivers|sends)[^.;]{0,50}?Q\\s*days?['’]?",
        "Q\\s*days?['’]?\\s*(?:prior\\s+|advance\\s+)?(?:written\\s+)?notice\\s+of\\s+(?:its\\s+intent(?:ion)?\\s+(?:not\\s+)?to\\s+|non-?)renew",
        "notice\\s+of\\s+non-?renewal[^.;]{0,40}?(?:at\\s+least\\s+)?Q\\s*days?",
      ]),
    format: days,
  },
  {
    key: "renewal_discussion_days",
    label: "Renewal discussion window",
    appliesTo: (c) => head(c, /\bterm\b|renew/i) || body(c, /renew/i),
    extract: (t) =>
      firstQuantity(t, [
        "(?:discuss|negotiate|confer|consult|meet)[^.;]{0,80}?renew[^.;]{0,80}?(?:at\\s+least\\s+|no\\s+later\\s+than\\s+|during\\s+the\\s+|within\\s+the\\s+)?Q\\s*-?\\s*days?",
        "Q\\s*-?\\s*days?['’]?\\s*(?:period|window)?[^.;]{0,60}?(?:to|in\\s+which\\s+to|during\\s+which\\s+(?:the\\s+parties\\s+)?(?:will|shall)|for\\s+the\\s+parties\\s+to)\\s+(?:discuss|negotiate|confer|consider)[^.;]{0,30}?renew",
        "Q\\s*-?\\s*days?\\s+(?:renewal\\s+)?(?:discussion|negotiation|consultation)\\s+(?:period|window)",
        "(?:at\\s+least\\s+|no\\s+later\\s+than\\s+)?Q\\s*days?\\s+(?:before|prior\\s+to)[^.;]{0,80}?(?:discuss|negotiate|confer|consult|meet)",
      ]),
    format: days,
  },
  {
    key: "payment_days",
    label: "Payment terms",
    appliesTo: (c) => head(c, /fee|payment|invoic|price/i) || body(c, /invoice/i),
    extract: (t) => {
      const n = t.match(/\bnet\s*(\d+)\b/i);
      if (n) return Number(n[1]);
      return firstQuantity(t, [
        "(?:pay|paid|payable|due)[^.;]{0,60}?within\\s+Q\\s*days?\\s+(?:of|after|from|following)",
        "within\\s+Q\\s*days?\\s+(?:of|after|from|following)\\s+(?:the\\s+)?(?:date\\s+of\\s+|receipt\\s+of\\s+)?(?:the\\s+|each\\s+|an\\s+|any\\s+|such\\s+)?(?:applicable\\s+|undisputed\\s+)?invoice",
        "invoices?[^.;]{0,60}?(?:are\\s+|shall\\s+be\\s+|will\\s+be\\s+)?(?:due|payable)[^.;]{0,20}?(?:within\\s+)?Q\\s*days?",
      ]);
    },
    format: days,
  },
  {
    key: "late_interest_pct",
    label: "Late payment interest",
    appliesTo: (c) => head(c, /fee|payment|invoic|price/i) || body(c, /late|overdue|past\s+due/i),
    extract: (t) => {
      const m =
        t.match(/\(?(\d+(?:\.\d+)?)\s*%\)?\s*(?:per\s+month|a\s+month|monthly|each\s+month)/i) ??
        t.match(/(\d+(?:\.\d+)?)\s+percent\s+(?:per\s+month|a\s+month|monthly)/i);
      if (m) return Number(m[1]);
      const w = t.match(/\b(one\s+and\s+one-half|one\s+and\s+a\s+half|one|two|half\s+of\s+one)\s+percent\s+(?:per\s+month|a\s+month|monthly)/i);
      if (w) {
        const table: Record<string, number> = { "one and one-half": 1.5, "one and a half": 1.5, one: 1, two: 2, "half of one": 0.5 };
        return table[w[1].toLowerCase().replace(/\s+/g, " ")] ?? null;
      }
      return null;
    },
    format: (v) => (v === null ? "none" : `${v}% per month`),
  },
  {
    key: "termination_convenience_days",
    label: "Termination for convenience notice",
    appliesTo: (c) => head(c, /terminat/i) || body(c, /for\s+convenience|without\s+cause|for\s+any\s+reason/i),
    extract: (t) => {
      const sents = sentences(t).filter((s) => /convenience|without\s+cause|for\s+any\s+reason|any\s+time/i.test(s) && /terminat/i.test(s));
      for (const s of sents) {
        const v = firstQuantity(s, [
          "Q\\s*days?['’]?\\s*(?:prior\\s+|advance\\s+)?(?:written\\s+)?notice",
          "(?:notice|upon)[^.;]{0,30}?(?:at\\s+least\\s+|no\\s+less\\s+than\\s+|not\\s+less\\s+than\\s+)?Q\\s*days?",
        ]);
        if (v !== null) return v;
        if (/immediately|at\s+any\s+time\s+(?:upon|on|by)\s+(?:written\s+)?notice/i.test(s)) return 0;
      }
      return null;
    },
    format: (v) => (v === null ? "not allowed" : v === 0 ? "immediate" : `${v} days`),
  },
  {
    key: "governing_law",
    label: "Governing law",
    appliesTo: (c) => head(c, /governing|law|jurisdiction/i) || body(c, /governed\s+by/i),
    extract: governingLaw,
    format: (v) => (v === null ? "not stated" : String(v)),
  },
  {
    key: "indemnity_mutual",
    label: "Mutual indemnity",
    appliesTo: (c) => head(c, /indemn/i) || body(c, /indemnif/i),
    extract: indemnityMutual,
    format: yesNo("mutual", "one way"),
  },
  {
    key: "confidentiality_years",
    label: "Confidentiality term",
    appliesTo: (c) => head(c, /confidential|\bterm\b|duration/i) || body(c, /confidential/i),
    extract: (t) => {
      const sents = sentences(t).filter((s) => !/trade\s+secret/i.test(s) || /\d|years?/i.test(s));
      for (const s of sents) {
        const v = firstQuantity(s, [
          "(?:for\\s+a\\s+(?:period|term)\\s+of|for)\\s+Q\\s*years?",
          "(?:survive|continue|remain\\s+in\\s+(?:full\\s+force\\s+and\\s+)?effect)[^.;]{0,80}?Q\\s*years?",
          "Q\\s*years?\\s+(?:after|following|from)\\s+(?:the\\s+)?(?:date\\s+of\\s+)?(?:its\\s+|each\\s+)?(?:disclosure|termination|expiration|the\\s+effective\\s+date|effective\\s+date)",
        ]);
        if (v !== null) return v;
      }
      return null;
    },
    format: (v) => (v === null ? "not stated" : `${v} years`),
  },
  {
    key: "trade_secrets_indefinite",
    label: "Trade secrets protected while they remain secret",
    appliesTo: (c) => head(c, /confidential|\bterm\b|duration/i) || body(c, /trade\s+secret/i),
    extract: (t) =>
      /trade\s+secrets?[^.;]{0,160}?(?:for\s+(?:as|so)\s+long\s+as|indefinitely|until\s+(?:such\s+)?(?:information\s+|it\s+|they\s+)?(?:no\s+longer|ceases?|cease)|perpetual)/i.test(t) ||
      /(?:for\s+(?:as|so)\s+long\s+as|until)[^.;]{0,80}?(?:remains?|qualif(?:y|ies))\s+(?:as\s+)?(?:a\s+)?trade\s+secrets?/i.test(t),
    format: yesNo("yes", "no"),
    presence: true,
  },
  {
    key: "residuals",
    label: "Residuals clause",
    appliesTo: (c) => head(c, /residual/i) || body(c, /residual|unaided\s+memor/i),
    extract: residualsPresent,
    format: yesNo("present", "none"),
    presence: true,
  },
  {
    key: "warranty_months",
    label: "Warranty period",
    appliesTo: (c) => head(c, /warrant/i),
    extract: (t) =>
      firstQuantity(t, [
        "warranty\\s+period\\s+(?:of|is|shall\\s+be|will\\s+be)\\s+Q\\s*months?",
        "(?:for\\s+(?:a\\s+period\\s+of\\s+)?|during\\s+(?:the\\s+)?(?:first\\s+)?)Q\\s*months?\\s+(?:after|following|from)",
        "Q\\s*-?\\s*months?\\s+(?:warranty|after\\s+(?:delivery|installation|acceptance))",
      ]),
    format: months,
  },
  {
    key: "data_use_restricted",
    label: "Data used only to provide the services",
    appliesTo: (c) => head(c, /data|privacy|security/i) || body(c, /customer\s+data|client\s+data|personal\s+(?:data|information)/i),
    extract: dataUseRestricted,
    format: yesNo("only to provide the services", "may be used for other purposes"),
  },
];

export const FEATURE_BY_KEY: Record<string, FeatureDef> = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

export function featureLabel(key: string): string {
  return FEATURE_BY_KEY[key]?.label ?? key;
}

export function formatValue(key: string, v: FeatureValue | null): string {
  const f = FEATURE_BY_KEY[key];
  return f ? f.format(v) : v === null ? "not stated" : String(v);
}

/** Extract a feature from one clause, or null if that clause does not state it. */
export function extractFromClause(clause: Clause | undefined, key: string): FeatureValue | null {
  const f = FEATURE_BY_KEY[key];
  if (!f || !clause) return null;
  return f.extract(clause.text);
}

/**
 * Extract a feature from a document, preferring a named clause and falling back
 * to every clause the feature applies to, in order.
 */
export function extractFromDocument(
  clauses: Clause[],
  key: string,
  preferClause?: string,
): { value: FeatureValue | null; clause?: string } {
  const f = FEATURE_BY_KEY[key];
  if (!f) return { value: null };
  const preferred = preferClause ? clauses.find((x) => x.id === preferClause) : undefined;
  const ordered = preferred ? [preferred, ...clauses.filter((c) => c !== preferred)] : clauses;
  if (f.presence) {
    let seenFalse: string | undefined;
    for (const c of ordered) {
      if (c !== preferred && !f.appliesTo(c)) continue;
      const v = f.extract(c.text);
      if (v === true) return { value: true, clause: c.id };
      if (v === false && !seenFalse) seenFalse = c.id;
    }
    // Wording that appears nowhere is absent: a document with no residuals clause has no residuals.
    return { value: false, clause: seenFalse };
  }
  for (const c of ordered) {
    if (c !== preferred && !f.appliesTo(c)) continue;
    const v = f.extract(c.text);
    if (v !== null) return { value: v, clause: c.id };
  }
  return { value: null };
}

/** Every feature value a clause states, for spotting what changed. */
export function clauseFeatures(clause: Clause): Record<string, FeatureValue | null> {
  const out: Record<string, FeatureValue | null> = {};
  for (const f of FEATURES) {
    if (!f.appliesTo(clause)) continue;
    out[f.key] = f.extract(clause.text);
  }
  return out;
}

export function valuesEqual(a: FeatureValue | null, b: FeatureValue | null): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

/** Does a value satisfy an assertion's comparison? */
export function satisfies(op: "eq" | "lte" | "gte", expected: FeatureValue, actual: FeatureValue | null): boolean {
  if (actual === null) return false;
  if (op === "eq") return valuesEqual(expected, actual);
  if (typeof expected !== "number" || typeof actual !== "number") return false;
  return op === "lte" ? actual <= expected : actual >= expected;
}

export interface AssertionResult {
  pass: boolean;
  actual: FeatureValue | null;
  clause?: string;
  evidence?: string;
}

/** Evaluate an assertion against a document. */
export function evaluateAssertion(clauses: Clause[], a: Assertion, preferClause?: string): AssertionResult {
  if (a.kind === "feature") {
    const { value, clause } = extractFromDocument(clauses, a.feature, preferClause);
    const c = clauses.find((x) => x.id === clause);
    return { pass: satisfies(a.op, a.value, value), actual: value, clause, evidence: c?.text };
  }
  // The wording counts wherever it appears; the hint only says where to look first.
  const pattern = new RegExp(a.pattern, "i");
  const hint = a.clauseHint ? new RegExp(a.clauseHint, "i") : null;
  const preferred = preferClause ? clauses.filter((c) => c.id === preferClause) : [];
  const hinted = hint ? clauses.filter((c) => hint.test(c.heading) || hint.test(c.text)) : [];
  const hit = [...preferred, ...hinted, ...clauses].find((c) => pattern.test(c.text));
  return { pass: Boolean(hit) === a.expect, actual: Boolean(hit), clause: hit?.id, evidence: hit?.text };
}

export function describeAssertion(a: Assertion): string {
  if (a.kind === "phrase") return a.expect ? a.label : `No ${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}`;
  const label = featureLabel(a.feature);
  const v = formatValue(a.feature, a.value);
  if (a.op === "eq") return `${label}: ${v}`;
  return `${label} ${a.op === "lte" ? "at most" : "at least"} ${v}`;
}

/** Key used to match assertions that talk about the same term. */
export function assertionKey(a: Assertion): string {
  return a.kind === "feature" ? `feature:${a.feature}` : `phrase:${a.label.toLowerCase()}`;
}
