/**
 * ATS keyword-gap analysis (pure, no AI, works offline).
 *
 * Surfaces terms a job posting *emphasises* that don't appear in the candidate's
 * résumé — the words an applicant-tracking system is most likely to screen on.
 * Honest by design: it points out gaps to consider, it does NOT tell anyone to
 * stuff keywords they can't back up.
 */

// Common English + job-ad boilerplate that carries no ATS signal.
const STOP = new Set(
  (
    "a an the and or of to in on for with at by from as is are be been being this that these those " +
    "we you your our us they it will can may should must have has had do does your role job work " +
    "team teams company companies opportunity opportunities candidate candidates applicant experience " +
    "experienced years year skills skill ability able strong excellent good great looking join joining " +
    "responsibilities responsibility requirements requirement including include includes such etc more " +
    "across within about into out over under per via not no yes who what when where why how which while " +
    "their his her its them then than also both each any all some most other another new using use used " +
    "help helping support supporting ensure ensuring provide providing deliver delivering build building " +
    "develop developing manage managing working ideal preferred plus benefits salary apply applications " +
    "environment culture fast paced growth grow success successful full time part remote hybrid office " +
    "please would like want need needs day days week weeks month months etc " +
    // number words + a few generic job-ad nouns that add noise, not signal
    "one two three four five six seven eight nine ten meet meeting customer customers " +
    "colleague colleagues stakeholder stakeholders " +
    // short function words, so 2-letter skills (Go, ML, AI, QA, UX, RF) can pass
    "if my me up re vs so no ok id hr"
  ).split(/\s+/),
);

const WORD = /[a-z][a-z0-9+#.]*/gi;

function tokens(text: string): string[] {
  // Keep 2-letter tokens: short skills (Go, ML, AI, QA, RF) matter, especially
  // in tech. Noise 2-letter words are handled by the stopword set above.
  return (text.toLowerCase().match(WORD) ?? []).filter((w) => w.length >= 2 && !STOP.has(w));
}

/** Word-boundary presence test (so "go" doesn't match "goal"). */
function mentions(haystack: string, term: string): boolean {
  const esc = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, "i").test(haystack);
}

export interface AtsGapResult {
  /** Emphasised posting terms/phrases missing from the résumé, best first. */
  missing: string[];
  /** How many of the surfaced terms the résumé already covers (0..surfaced). */
  covered: number;
  /** Rough 0..100 coverage of the surfaced terms (higher = better ATS overlap). */
  score: number;
}

/**
 * Compare a job description against résumé text and return the emphasised terms
 * the résumé is missing. `limit` caps how many terms we consider (default 12).
 */
export function atsKeywordGaps(description: string, resumeText: string, limit = 12): AtsGapResult {
  if (!description) return { missing: [], covered: 0, score: 100 };

  // Count unigram + bigram frequency; bigrams (e.g. "machine learning") are more
  // meaningful, so give them a weight bump.
  const toks = tokens(description);
  const freq = new Map<string, number>();
  const display = new Map<string, string>(); // lowercase key -> nicest original casing
  const bump = (term: string, weight: number) => {
    const key = term.toLowerCase();
    freq.set(key, (freq.get(key) ?? 0) + weight);
    if (!display.has(key)) display.set(key, term);
  };

  for (const t of toks) bump(t, 1);
  for (let i = 0; i < toks.length - 1; i++) bump(`${toks[i]} ${toks[i + 1]}`, 2.2);

  // Prefer the original casing from the raw description for nicer display.
  for (const raw of description.match(/[A-Za-z][A-Za-z0-9+#.]*(?:\s+[A-Za-z][A-Za-z0-9+#.]*)?/g) ?? []) {
    const key = raw.toLowerCase();
    if (display.has(key) && /[A-Z]/.test(raw)) display.set(key, raw);
  }

  const ranked = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    // A bigram whose two words are both already top unigrams is redundant noise;
    // keep it only when it's genuinely frequent.
    .filter(([term, w]) => (term.includes(" ") ? w >= 4.4 : w >= 2))
    .slice(0, limit)
    .map(([key]) => display.get(key) ?? key);

  const surfaced = ranked.length;
  const missing = ranked.filter((term) => !mentions(resumeText, term));
  const covered = surfaced - missing.length;
  const score = surfaced ? Math.round((covered / surfaced) * 100) : 100;
  return { missing, covered, score };
}
