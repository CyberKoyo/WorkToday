import { MAX_FIELDS, MAX_LABEL_LEN, MAX_OPTIONS, type FieldDescriptor, type MapResponse, type ProfileKey } from '@wf/shared';
import { getMapCache, saveMapCache } from '../storage/store';
import { DEFAULT_API_BASE } from './apiBase';
import { localKey } from './localMap';

type Code = 'rate_limited' | 'server' | 'network' | 'bad_response';
export class MapError extends Error {
  constructor(public code: Code, message: string) { super(message); this.name = 'MapError'; }
}

// Unicode-aware: an ASCII-only fold turns every Japanese or Cyrillic label into the same empty key.
const keyNorm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/['’‘]/g, '').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

export function cacheKey(f: FieldDescriptor): string {
  const section = keyNorm((f.section ?? '').replace(/\d+\s*$/, ''));
  return `${f.kind}|${section}|${keyNorm(f.label)}`;
}
// A label with no letters or digits says nothing about the field: never reuse or share its mapping.
const cacheable = (f: FieldDescriptor) => keyNorm(f.label) !== '';
const repKey = (f: FieldDescriptor) => (cacheable(f) ? cacheKey(f) : `id|${f.id}`);

// Server rejects bodies over 64_000 chars; leave headroom for the JSON envelope.
const MAX_BODY_CHARS = 60_000;

const clip = (s: string) => s.slice(0, MAX_LABEL_LEN);

/** The descriptor as the server accepts it: long legal labels and option lists are trimmed. */
function forWire(f: FieldDescriptor): FieldDescriptor {
  const d: FieldDescriptor = { id: f.id, label: clip(f.label), kind: f.kind, required: f.required };
  if (f.options) d.options = f.options.slice(0, MAX_OPTIONS).map(clip);
  if (f.section) d.section = clip(f.section);
  return d;
}

/** Split into requests within the server's field-count and body-size limits. */
function batches(fields: FieldDescriptor[]): FieldDescriptor[][] {
  const out: FieldDescriptor[][] = [];
  let cur: FieldDescriptor[] = [];
  let size = 0;
  for (const f of fields) {
    const len = JSON.stringify(f).length + 1;
    if (cur.length && (cur.length >= MAX_FIELDS || size + len > MAX_BODY_CHARS)) { out.push(cur); cur = []; size = 0; }
    cur.push(f);
    size += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function request(fetchImpl: typeof fetch, apiBase: string, fields: FieldDescriptor[]): Promise<MapResponse> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}/v1/map-fields`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }),
    });
  } catch {
    throw new MapError('network', 'Could not reach the mapping service. Check your connection.');
  }
  if (res.status === 429) throw new MapError('rate_limited', 'Mapping service is busy. Try again in a minute.');
  if (!res.ok) throw new MapError('server', `Mapping service error (HTTP ${res.status}).`);
  let data: MapResponse;
  try { data = await res.json(); } catch { throw new MapError('bad_response', 'Mapping service returned an unreadable reply.'); }
  if (!Array.isArray(data?.mappings)) throw new MapError('bad_response', 'Mapping service returned an unreadable reply.');
  return data;
}

// The mapping server's slips, seen live (UKG 2026-12-07): "Former Name" read as the preferred name, an education
// entry's Description as a job's, "Secondary Phone" as the phone. Checked on cached answers too, so a stored slip stops as well.
const FORMER = /\b(former|maiden|previous|prior|other|alias|birth)\b/i;
export function plausible(f: FieldDescriptor, key: ProfileKey | null): ProfileKey | null {
  const section = f.section ?? '';
  if (key === 'preferredName' && FORMER.test(f.label)) return null;
  // A second number box wants a second number; the profile has one (live UKG "Secondary Phone" got it twice).
  if (key === 'phone' && /\b(secondary|alternate|alternative|other|second|additional)\b|\bphone\s*2\b/i.test(f.label)) return null;
  if (key?.startsWith('work.') && /educat|school/i.test(section) && !/experience|employ|work/i.test(section)) return null;
  if (key?.startsWith('edu.') && /experience|employ|work/i.test(section) && !/educat|school/i.test(section)) return null;
  return key;
}

export async function mapFields(
  fields: FieldDescriptor[],
  // onFail: the server could not be reached or answered badly. With it, the cached mappings are kept and the rest read
  // by the built-in label rules (localKey) instead of the fill stopping; without it, the MapError is thrown.
  opts: { fetchImpl?: typeof fetch; apiBase?: string; onFail?: (e: MapError) => void } = {},
): Promise<Map<string, ProfileKey | null>> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiBase = opts.apiBase ?? (import.meta.env.WXT_API_BASE || DEFAULT_API_BASE);
  const cache = await getMapCache();
  const out = new Map<string, ProfileKey | null>();
  const misses: FieldDescriptor[] = [];
  for (const f of fields) {
    const hit = cacheable(f) && cache[cacheKey(f)];
    if (hit) out.set(f.id, plausible(f, hit)); else misses.push(f);
  }
  if (!misses.length) return out;

  // A label repeated across groups (Job Title in Work Experience 1..n) is asked once.
  const reps = new Map<string, FieldDescriptor>();
  for (const f of misses) if (!reps.has(repKey(f))) reps.set(repKey(f), f);
  const byId = new Map<string, ProfileKey | null>();
  try {
    for (const batch of batches([...reps.values()].map(forWire))) {
      for (const m of (await request(fetchImpl, apiBase, batch)).mappings) byId.set(m.id, m.profileKey);
    }
  } catch (e) {
    if (!(e instanceof MapError) || !opts.onFail) throw e;
    opts.onFail(e);
    for (const f of misses) out.set(f.id, localKey(f)); // not cached: the server's answer replaces it next time
    return out;
  }

  for (const f of misses) {
    const key = plausible(f, byId.get(reps.get(repKey(f))!.id) ?? null);
    out.set(f.id, key);
    if (key && cacheable(f)) cache[cacheKey(f)] = key;
  }
  await saveMapCache(cache);
  return out;
}
