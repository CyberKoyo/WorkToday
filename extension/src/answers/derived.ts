import { parseDegree } from '../fill/degree';
import type { Profile } from '../profile/profile';

// Yes/No questions answered without Gemini, from the profile or a default (live Avature Bloomberg, where each went to it).
const RANK = { hs: 0, associate: 1, bachelor: 2, master: 3, mba: 3, doctorate: 4, jd: 4, md: 4 } as const;
const SANCTIONED = /\b(cuba|iran|north korea|syria|crimea|donetsk|luhansk)\b/i;

/** "Yes" or "No" from the profile, or null when it does not settle the question. `month`: today as YYYY-MM. */
export function derivedAnswer(label: string, options: string[] | undefined, p: Profile, month: string): 'Yes' | 'No' | null {
  if (!options?.some((o) => /^yes$/i.test(o.trim())) || !options.some((o) => /^no$/i.test(o.trim()))) return null;
  // "…in-person in the office: 4 days per week. Are you able to meet this requirement with or without reasonable
  // accommodation?": the applicant is applying for the role as posted.
  if (/\bwith or without (a )?(reasonable )?accommodations?\b/i.test(label) && /\b(able|can you)\b/i.test(label)) return 'Yes';
  // "Are you living in or physically located in … Cuba, Iran, North Korea …?": not where the profile says they live.
  if (SANCTIONED.test(label) && /\b(living|located|resid\w*|based)\b/i.test(label) && p.country.trim()
    && ![p.country, p.state, p.city].some((v) => v.trim() && SANCTIONED.test(v))) return 'No';
  // "Are you a National of Cuba, Iran, North Korea or Syria?": a US citizen is answered No. shortcut: a dual national
  // must change it, which is why it is purple (to check); ask in the profile if one says it went wrong.
  if (SANCTIONED.test(label) && /\b(national|citizen)(s|ship)?\s+of\b/i.test(label) && p.usCitizen === 'yes') return 'No';
  // "Are you currently bound by a non-compete agreement?": hardly anyone applying is; No, to check (applicant's choice
  // 2026-12-06, not in the profile). Not "Are you willing to sign one?": a No there refuses it.
  if (/\bnon-?compete\b/i.test(label) && /\b(bound|subject|party|signed|under)\b/i.test(label) && !/\b(willing|agree)\b/i.test(label)) return 'No';
  // "This role requires a: Master's Degree or Equivalent Experience. Do you meet the above experience requirement?"
  const need = /\brequire/i.test(label) && /\bmeet\b/i.test(label) ? parseDegree(label) : null;
  if (need) {
    const held = p.education.filter((e) => e.endDate && e.endDate.slice(0, 7) <= month).map((e) => parseDegree(e.degree)).filter((d) => !!d);
    if (held.some((d) => RANK[d.level] >= RANK[need.level])) return 'Yes';
    // Equivalent experience is years of full-time work: internships alone are not it.
    if (p.work.every((w) => /\bintern(ship)?\b/i.test(w.title))) return 'No';
  }
  return null;
}
