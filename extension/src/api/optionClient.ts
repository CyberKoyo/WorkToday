import { DEFAULT_API_BASE } from './apiBase';
import { getOptionCache, saveOptionCache } from '../storage/store';

// The mapping server's reading of an option list the local matching could not place: which option means each of a
// profile field's fixed answers. Sent: the question, its options and the fixed answers, never the applicant's own one.
// Kept per list, so a form's standard EEO lists are asked once.
const clip = (s: string, n: number) => s.slice(0, n);

/** One option index (or null) per meaning; all null when the server cannot be asked. */
export async function matchMeanings(label: string, options: string[], meanings: string[],
  opts: { fetchImpl?: typeof fetch; apiBase?: string } = {}): Promise<Array<number | null>> {
  const key = [label, ...options, '|', ...meanings].join('\u0001');
  const cache = await getOptionCache();
  if (cache[key]) return cache[key]!;
  const none = meanings.map(() => null);
  if (options.length > 60) return none; // a lookup list (countries, schools), not a fixed set of answers
  const apiBase = opts.apiBase ?? (import.meta.env.WXT_API_BASE || DEFAULT_API_BASE);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${apiBase}/v1/match-options`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: clip(label, 300), options: options.map((o) => clip(o, 300)), meanings }),
    });
    if (!res.ok) return none;
    const m = ((await res.json()) as { matches?: unknown }).matches;
    if (!Array.isArray(m) || m.length !== meanings.length) return none;
    const matches = m.map((i) => (Number.isInteger(i) && (i as number) >= 0 && (i as number) < options.length ? i as number : null));
    await saveOptionCache({ ...cache, [key]: matches });
    return matches;
  } catch {
    return none; // the field stays highlighted, as before
  }
}
