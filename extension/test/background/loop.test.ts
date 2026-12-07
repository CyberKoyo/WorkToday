import { describe, it, expect, vi } from 'vitest';
import { rowLogged } from '../../src/background/loop';

describe('rowLogged', () => {
  it("waits for the job's row, logged after it reported", async () => {
    const read = vi.fn().mockResolvedValueOnce([{ at: 5 }]).mockResolvedValueOnce([{ at: 5 }, { at: 12 }]);
    expect(await rowLogged(10, read, async () => {})).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('gives up after a few seconds when nothing is logged', async () => {
    const wait = vi.fn(async () => {});
    expect(await rowLogged(10, async () => [{ at: 1 }], wait)).toBe(false);
    expect(wait).toHaveBeenCalledTimes(10);
  });
});
