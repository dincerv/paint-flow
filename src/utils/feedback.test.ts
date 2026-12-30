import { afterEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';
import { MemoryStore } from '../services/storage';
import { Feedback, runPitch, taps } from './feedback';

vi.mock('@capacitor/haptics', async (original) => ({ ...(await original<object>()), Haptics: { impact: vi.fn(async () => {}) } }));

/** Everything the game can play. */
const playAll = (f: Feedback) => {
  f.unlock();
  f.peel();
  f.peel(true);
  for (const k of ['launch', 'pop', 'tray', 'warn', 'no', 'lose', 'sprinkle', 'join', 'win', 'stamp', 'slot', 'city'] as const) f[k]();
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('feedback', () => {
  it('climbs gently and never falls or runs away', () => {
    const run = Array.from({ length: 40 }, (_, i) => runPitch(i));
    run.slice(1).forEach((f, i) => expect(f).toBeGreaterThanOrEqual(run[i]));
    expect(run[2] / run[0]).toBeLessThan(1.2);
    expect(run[39]).toBeLessThan(2000);
  });

  it('is on by default and remembers being switched off', async () => {
    const store = new MemoryStore();
    const feedback = await Feedback.load(store);
    expect(feedback.on).toBe(true);
    expect(feedback.toggle()).toBe(false);
    expect((await Feedback.load(store)).on).toBe(false);
  });

  it('stays quiet without an error where there is no sound and no vibration', async () => {
    vi.stubGlobal('navigator', {});
    playAll(await Feedback.load(new MemoryStore()));
    vi.stubGlobal('navigator', undefined);
    playAll(await Feedback.load(new MemoryStore()));
    vi.stubGlobal('navigator', { vibrate: () => { throw new Error('not allowed'); } });
    playAll(await Feedback.load(new MemoryStore()));
  });

  it('vibrates when a bucket is used up and on the postmark, but not before the first touch', async () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate, userActivation: { hasBeenActive: false } });
    const f = await Feedback.load(new MemoryStore());
    f.stamp();
    expect(vibrate).not.toHaveBeenCalled();
    vi.stubGlobal('navigator', { vibrate, userActivation: { hasBeenActive: true } });
    f.pop();
    f.stamp();
    f.peel(); // one of many
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it('turns the shakes into taps in the iPhone app', async () => {
    expect(taps(8)).toEqual([{ at: 0, style: 'LIGHT' }]);
    expect(taps([35, 30, 15])).toEqual([{ at: 0, style: 'HEAVY' }, { at: 65, style: 'MEDIUM' }]);
    vi.useFakeTimers();
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    (await Feedback.load(new MemoryStore())).stamp();
    vi.runAllTimers();
    vi.useRealTimers();
    expect(Haptics.impact).toHaveBeenCalledTimes(2);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('plays every sound, and none of them once muted', async () => {
    let played = 0;
    const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    const node = () => ({ gain: param, frequency: param, connect: (to: unknown) => to, start: () => played++, stop() {} });
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      currentTime = 0;
      sampleRate = 8000;
      createOscillator = node;
      createGain = node;
      createBiquadFilter = node;
      createBufferSource = node;
      createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
      resume = async () => {};
      suspend = async () => {}; // the state stays, so only the mute button can keep it quiet
    });
    const f = await Feedback.load(new MemoryStore());
    playAll(f);
    expect(played).toBeGreaterThan(25);
    f.toggle();
    played = 0;
    playAll(f);
    expect(played).toBe(0);
  });
});
