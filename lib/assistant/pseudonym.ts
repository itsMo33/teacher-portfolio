/** Hides people's names from the language model: every teacher gets a code («T7»). What the model reads (the question, the
 *  earlier turns, the tools' answers) carries only codes; the answer it writes is turned back into names here, on the server.
 *  A name is matched whole -- the full name, and the short "first last" form the school's tables use. */

export interface Person {
  id: string;
  name: string;
}

// Arabic letters only: not the Arabic comma, semicolon or question mark, which sit next to names in a sentence
const ARABIC_LETTER = "\\u0621-\\u063F\\u0641-\\u064A\\u0671-\\u06D3";

function norm(s: string): string {
  return s
    .replace(/[ً-ٰٟـ]/g, "") // diacritics and tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface Pseudonymizer {
  codeOf: (id: string) => string | null;
  nameOf: (code: string) => string | null;
  idOf: (code: string) => string | null;
  /** Names in the text become codes. */
  encode: (text: string) => string;
  /** Codes in the text become names. */
  decode: (text: string) => string;
  /** The code of the person a text names (a code, a full name or a short name), if any. */
  resolve: (text: string) => string | null;
}

export function makePseudonymizer(people: Person[]): Pseudonymizer {
  // the same person always gets the same code: codes follow the order of the ids
  const sorted = [...people].sort((a, b) => a.id.localeCompare(b.id));
  const codeById = new Map<string, string>();
  const personByCode = new Map<string, Person>();
  sorted.forEach((p, i) => {
    const code = `T${i + 1}`;
    codeById.set(p.id, code);
    personByCode.set(code, p);
  });

  // every spelling of a name, longest first (so a full name wins over its short form)
  const variants: { text: string; code: string }[] = [];
  for (const p of sorted) {
    const code = codeById.get(p.id)!;
    const words = norm(p.name).split(" ").filter(Boolean);
    const forms = new Set<string>([words.join(" ")]);
    if (words.length >= 3) forms.add(`${words[0]} ${words[words.length - 1]}`);
    for (const f of forms) if (f.length >= 5) variants.push({ text: f, code });
  }
  variants.sort((a, b) => b.text.length - a.text.length);

  const encode = (text: string): string => {
    // match on a normalised copy, replace at the same positions of the original (normalising only removes or swaps characters
    // one for one, except marks, so positions are tracked)
    let out = text;
    for (const v of variants) {
      // a one-letter prefix (و، ف، ب، ل، ك) may be stuck to the name: «وأحمد», «لمؤيد»
      const re = new RegExp(`(?<=(?<![${ARABIC_LETTER}])[وفبلك]|(?<![${ARABIC_LETTER}]))${escapeRegExp(v.text).replace(/ /g, "\\s+")}(?![${ARABIC_LETTER}])`, "g");
      out = normalisedReplace(out, re, v.code);
    }
    return out;
  };

  const decode = (text: string): string => text.replace(/\bT(\d{1,4})\b/g, (m) => personByCode.get(m)?.name ?? m);

  const resolve = (text: string): string | null => {
    const t = text.trim();
    if (/^T\d{1,4}$/.test(t)) return personByCode.has(t) ? t : null;
    const encoded = encode(t);
    const found = encoded.match(/\bT\d{1,4}\b/);
    return found && personByCode.has(found[0]) ? found[0] : null;
  };

  return {
    codeOf: (id) => codeById.get(id) ?? null,
    nameOf: (code) => personByCode.get(code)?.name ?? null,
    idOf: (code) => personByCode.get(code)?.id ?? null,
    encode,
    decode,
    resolve,
  };
}

/** Replaces matches of a pattern that is written against the normalised spelling, in a text that is not normalised. */
function normalisedReplace(text: string, re: RegExp, code: string): string {
  // character-by-character map from the original to its normalised form (a dropped mark maps to "")
  const pieces = [...text].map((ch) => norm(ch) || (/\s/.test(ch) ? " " : ""));
  const flat = pieces.join("");
  const starts: number[] = [];
  pieces.forEach((p, i) => {
    for (let k = 0; k < p.length; k++) starts.push(i);
  });
  const chars = [...text];
  let result = "";
  let cursor = 0;
  for (const m of flat.matchAll(re)) {
    const from = starts[m.index ?? 0];
    const lastNorm = (m.index ?? 0) + m[0].length - 1;
    const to = starts[lastNorm];
    result += chars.slice(cursor, from).join("") + code;
    cursor = to + 1;
  }
  return result + chars.slice(cursor).join("");
}
