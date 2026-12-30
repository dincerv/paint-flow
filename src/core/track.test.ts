import { describe, expect, it } from 'vitest';
import { getTrack, loopLength } from './track';

describe('track', () => {
  const N = 5;
  const t = getTrack(N);

  it('has 4N+4 stations with corners at 0, N+1, 2N+2, 3N+3', () => {
    expect(t).toHaveLength(loopLength(N));
    expect(loopLength(N)).toBe(24);
    for (const pos of [0, N + 1, 2 * N + 2, 3 * N + 3]) {
      expect(t[pos].side).toBe('corner');
      expect(t[pos].ray).toEqual([]);
    }
  });

  it('goes clockwise from the bottom-left: up the left side first', () => {
    expect(t[1]).toMatchObject({ side: 'left', line: 4 });
    expect(t[N]).toMatchObject({ side: 'left', line: 0 });
    expect(t[N + 2]).toMatchObject({ side: 'top', line: 0 });
    expect(t[2 * N + 3]).toMatchObject({ side: 'right', line: 0 });
    expect(t[3 * N + 4]).toMatchObject({ side: 'bottom', line: 4 });
    expect(t[4 * N + 3]).toMatchObject({ side: 'bottom', line: 0 });
  });

  it('rays look inward from each side', () => {
    expect(t[N].ray).toEqual([0, 1, 2, 3, 4]); // left, row 0 → looks right
    expect(t[N + 2].ray).toEqual([0, 5, 10, 15, 20]); // top, col 0 → looks down
    expect(t[2 * N + 3].ray).toEqual([4, 3, 2, 1, 0]); // right, row 0 → looks left
    expect(t[3 * N + 4].ray).toEqual([24, 19, 14, 9, 4]); // bottom, col 4 → looks up
  });
});
