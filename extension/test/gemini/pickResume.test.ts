import { describe, it, expect, vi } from 'vitest';
import { pickResume } from '../../src/gemini/pickResume';

const file = (name: string) => ({ name, type: 'application/pdf', dataBase64: 'JVBERg==' });
const reply = (resume: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ resume }) }] } }] }));

describe('pickResume', () => {
  it('sends every version numbered with the job, and takes the number back', async () => {
    const f = vi.fn().mockResolvedValue(reply(1));
    expect(await pickResume([file('swe.pdf'), file('data.pdf')], 'Data Analyst. SQL, Tableau.', 'K', f)).toBe(1);
    const parts = JSON.parse(f.mock.calls[0]![1].body).contents[0].parts;
    expect(parts.map((p: { text?: string }) => p.text ?? 'file')).toEqual(['RESUME 0 (swe.pdf):', 'file', 'RESUME 1 (data.pdf):', 'file', expect.stringContaining('SQL, Tableau.')]);
  });
  it('keeps the first for one resume, no job text, or a number out of range', async () => {
    const f = vi.fn().mockResolvedValue(reply(7));
    expect(await pickResume([file('a.pdf')], 'job', 'K', f)).toBe(0);
    expect(await pickResume([file('a.pdf'), file('b.pdf')], '', 'K', f)).toBe(0);
    expect(f).not.toHaveBeenCalled();
    expect(await pickResume([file('a.pdf'), file('b.pdf')], 'job', 'K', f)).toBe(0);
  });
});
