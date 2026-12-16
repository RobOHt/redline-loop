// Text helpers shared by the extractors, the diff and the comparison.

/** Normalize for equality checks: curly quotes, dashes, whitespace, case. */
export function normalize(s: string): string {
  return s
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Same text for review purposes: ignores case, spacing, quote style and a trailing period. */
export function sameText(a: string, b: string): boolean {
  return normalize(a).replace(/[.;]\s*$/, "") === normalize(b).replace(/[.;]\s*$/, "");
}

/** Split into words, whitespace runs and single punctuation marks, keeping everything. */
export function tokenize(s: string): string[] {
  return s.match(/\s+|[A-Za-z0-9À-ɏ$%]+(?:['’.,][A-Za-z0-9]+)*|[^\sA-Za-z0-9]/g) ?? [];
}

export function countWords(s: string): number {
  return (s.match(/[A-Za-z0-9$%]+/g) ?? []).length;
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Parse "twelve", "forty-five", "one hundred eighty", "12" into a number. */
export function parseNumberWord(raw: string): number | null {
  const s = raw.toLowerCase().replace(/[‐-―-]/g, " ").replace(/\band\b/g, " ").trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  let total = 0;
  let current = 0;
  for (const p of parts) {
    if (p in UNITS) current += UNITS[p];
    else if (p in TENS) current += TENS[p];
    else if (p === "hundred") current = (current || 1) * 100;
    else if (p === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
    } else return null;
  }
  return total + current;
}

const NUMBER_WORD =
  "(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)(?:[\\s-]+(?:and[\\s-]+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand))*)";

/**
 * A quantity as contracts write it: "twelve (12)", "12", "twelve", "(12)".
 * Capture groups: 1 = word form, 2 = digits in parentheses, 3 = bare digits.
 */
export const QUANTITY = `(?<![A-Za-z0-9])(?:(${NUMBER_WORD})(?![a-z])\\s*(?:\\((\\d+(?:\\.\\d+)?)\\))?|\\(?(\\d+(?:\\.\\d+)?)\\)?)`;

/** Number of capturing groups in a regex source, ignoring escapes, classes and (?: groups. */
export function countGroups(source: string): number {
  let n = 0;
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") inClass = true;
    else if (ch === "(" && source[i + 1] !== "?") n++;
    else if (ch === "(" && source.slice(i + 1, i + 3) === "?<" && source[i + 3] !== "=" && source[i + 3] !== "!") n++;
  }
  return n;
}

/** Read a QUANTITY match, preferring the digits when both forms are present. */
export function quantityValue(m: RegExpMatchArray, offset = 1): number | null {
  const word = m[offset];
  const paren = m[offset + 1];
  const bare = m[offset + 2];
  if (paren) return Number(paren);
  if (bare) return Number(bare);
  if (word) return parseNumberWord(word);
  return null;
}

/** Find "word (digits)" pairs that disagree, e.g. "thirty (60) days". */
export function numberMismatches(s: string): { text: string; word: number; digits: number }[] {
  const re = new RegExp(`\\b(${NUMBER_WORD})\\s*\\((\\d+(?:\\.\\d+)?)\\)`, "gi");
  const out: { text: string; word: number; digits: number }[] = [];
  for (const m of s.matchAll(re)) {
    const w = parseNumberWord(m[1]);
    const d = Number(m[2]);
    if (w !== null && w !== d) out.push({ text: m[0], word: w, digits: d });
  }
  return out;
}

/** Spell a number the way the dataset writes it: "twelve (12)". */
export function spelled(n: number): string {
  const words = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  ];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  let w: string;
  if (n < 20) w = words[n];
  else if (n < 100) w = tens[Math.floor(n / 10)] + (n % 10 ? `-${words[n % 10]}` : "");
  else if (n < 1000) {
    const rest = n % 100;
    w = `${words[Math.floor(n / 100)]} hundred` + (rest ? ` ${spelled(rest).replace(/\s*\(\d+\)$/, "")}` : "");
  } else w = String(n);
  return `${w} (${n})`;
}

/** Split text into sentences, keeping abbreviations like "U.S." together well enough for clauses. */
export function sentences(s: string): string[] {
  return s
    .split(/(?<=[.;])\s+(?=[A-Z(])/)
    .map((x) => x.trim())
    .filter(Boolean);
}
