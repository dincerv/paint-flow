import type { LevelData } from './types';

/**
 * 5×5 test board: rows 0-1 are color 0, rows 2-3 color 1, row 4 void.
 *   00000
 *   00000
 *   11111
 *   11111
 *   .....
 */
export function tiny(over: Partial<LevelData> = {}): LevelData {
  return {
    id: 'tiny',
    name: 'Tiny',
    location: 'Test',
    size: 5,
    palette: ['#ff0000', '#0000ff'],
    grid: ['00000', '00000', '11111', '11111', '.....'],
    queue: [[{ color: 0, ammo: 10 }], [{ color: 1, ammo: 10 }]],
    beltCapacity: 5,
    traySlots: 5,
    ...over,
  };
}
