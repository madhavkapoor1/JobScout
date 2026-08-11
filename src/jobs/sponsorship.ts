/**
 * Best-effort visa-sponsorship signal from a job's (HTML-stripped) description.
 * Three states, because most postings simply don't mention it:
 *   "yes"     — the posting says sponsorship is offered/available.
 *   "no"      — the posting explicitly rules it out ("no visa sponsorship",
 *               "must have the right to work without sponsorship", ...).
 *   "unknown" — not mentioned either way (the common case).
 *
 * An explicit "no" is decisive (wins over any positive mention), because a
 * company that bothers to say it won't sponsor means it. Pure + tested; no AI.
 */
export type Sponsorship = "yes" | "no" | "unknown";

// Words that, near a sponsorship mention, flip it negative.
const NEGATION =
  /\b(no|not|cannot|can'?t|can not|won'?t|will not|unable|without|do not|does not|don'?t|doesn'?t|are not|aren'?t|is not|isn'?t|never|excluded?|ineligible|not able)\b/;

// Immigration context required before a bare "sponsor" (vs. "event sponsor")
// counts. The noun "sponsorship" is immigration-specific enough on its own.
const IMMIGRATION =
  /visa|immigration|work permit|work authori|right to work|authori[sz]ed to work|tier 2|skilled worker|h-?1b|relocat/;

export function detectSponsorship(description: string): Sponsorship {
  if (!description) return "unknown";
  const t = description.toLowerCase();
  let sawPositive = false;
  const re = /sponsor(ship|ing|ed|s)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t)) !== null) {
    const isNoun = m[0].startsWith("sponsorship");
    const from = Math.max(0, m.index - 45);
    const to = Math.min(t.length, m.index + m[0].length + 45);
    const window = t.slice(from, to);
    // Skip non-immigration uses of the bare verb ("proud event sponsor").
    if (!isNoun && !IMMIGRATION.test(window)) continue;
    if (NEGATION.test(window)) return "no"; // explicit no is decisive
    sawPositive = true;
  }
  return sawPositive ? "yes" : "unknown";
}
