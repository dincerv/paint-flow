/**
 * Prove levels solvable and score their difficulty.
 *
 *   npx tsx tools/solve.ts src/levels/generated/*.json
 *
 * Exits with code 1 if any level is invalid or unsolvable.
 */
import { readFile } from 'node:fs/promises';
import { solveLevel, validateLevel, type LevelData } from '../src/core';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: tsx tools/solve.ts <level.json…>');
  process.exit(1);
}

let bad = 0;
for (const file of files) {
  const level = JSON.parse(await readFile(file, 'utf8')) as LevelData;
  const errors = validateLevel(level);
  if (errors.length) {
    bad++;
    console.log(`✗ ${file}: invalid: ${errors.join('; ')}`);
    continue;
  }
  const r = solveLevel(level);
  if (!r.solvable) bad++;
  console.log(
    `${r.solvable ? '✓' : '✗'} ${file}  difficulty ${r.difficulty}  method ${r.method}  ` +
      `random win ${Math.round(r.randomWinRate * 100)}%  tray peak ${r.trayPeak}/${level.traySlots}  ticks ${r.ticks}`,
  );
}
process.exit(bad ? 1 : 0);
