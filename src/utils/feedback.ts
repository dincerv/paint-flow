import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { KeyValueStore } from '../services/storage';

const KEY = 'sound';
/** Hits closer together than this belong to one run and climb the scale. */
const RUN_MS = 650;
/** Buckets can peel faster than the ear wants to hear. */
const MIN_GAP_MS = 55;
const PENTATONIC = [0, 2, 4, 7, 9];
/** Two tray warnings closer together than this are one. */
const WARN_GAP_MS = 900;

/** Pitch (Hz) of the nth hit in a row: up a soft pentatonic scale, one step every other hit, then it stays. */
export function runPitch(hit: number): number {
  const i = Math.min(12, Math.floor(hit / 2));
  return 392 * 2 ** ((PENTATONIC[i % 5] + 12 * Math.floor(i / 5)) / 12);
}

/** iPhones do not shake for a time but tap with a strength: a longer shake becomes a stronger tap. */
export function taps(pattern: number | number[]): { at: number; style: ImpactStyle }[] {
  let at = 0;
  return [pattern].flat().flatMap((ms, i) => {
    const tap = { at, style: ms < 15 ? ImpactStyle.Light : ms < 30 ? ImpactStyle.Medium : ImpactStyle.Heavy };
    at += ms;
    return i % 2 ? [] : [tap];
  });
}

/**
 * The one place that shakes the device, in ms (on, off, on ...). The iPhone app needs the Haptics plugin;
 * Android, app or browser, takes the pattern as it is. Where nothing can vibrate (iOS Safari, desktop) or it is
 * not allowed, nothing happens.
 */
function vibrate(pattern: number | number[]): void {
  try {
    if (Capacitor.getPlatform() === 'ios') {
      for (const { at, style } of taps(pattern)) setTimeout(() => void Haptics.impact({ style }).catch(() => {}), at);
      return;
    }
    const nav = globalThis.navigator;
    // Browsers log an error if a page vibrates before anyone has touched it.
    if (nav?.userActivation?.hasBeenActive !== false) nav?.vibrate?.(pattern);
  } catch {
    /* not allowed here */
  }
}

/**
 * Everything the player hears and feels, one method per thing that happens in the game. The mute button turns
 * the sounds off, not the vibration. Sounds are made on the spot with Web Audio: no files to load. The context
 * is created on the first touch, because browsers and phones keep it silent before that.
 */
export class Feedback {
  private ctx?: AudioContext;
  private out!: GainNode;
  private hits = 0;
  private lastHit = -Infinity;
  private lastWarn = -Infinity;
  private asleep = false;

  private constructor(
    private store: KeyValueStore,
    public on: boolean,
  ) {}

  static async load(store: KeyValueStore): Promise<Feedback> {
    return new Feedback(store, (await store.get(KEY)) !== 'off');
  }

  /** Call from input handlers. Also brings the sound back after a phone call or the lock screen. */
  unlock(): void {
    if (!this.on || this.asleep || typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.5;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  toggle(): boolean {
    this.on = !this.on;
    void this.store.set(KEY, this.on ? 'on' : 'off');
    if (this.on) this.unlock();
    else void this.ctx?.suspend();
    return this.on;
  }

  /** The app went to the background / came back. */
  sleep(): void {
    this.asleep = true;
    void this.ctx?.suspend();
  }

  wake(): void {
    this.asleep = false;
    if (this.on && this.ctx) void this.ctx.resume();
  }

  // ---------------------------------------------------------------- what the game plays

  /** A tile snaps off and is sucked in: a click, then a short upward slide. The `last` few have more body. */
  peel(last = false): void {
    if (last) vibrate(8);
    const now = performance.now();
    if (now - this.lastHit > RUN_MS) this.hits = 0;
    else if (now - this.lastHit < MIN_GAP_MS) return;
    this.lastHit = now;
    const f = runPitch(this.hits++);
    this.noise(0.02, last ? 0.09 : 0.05, 3200);
    this.tone(f * 0.84, last ? 0.2 : 0.13, last ? 0.2 : 0.16, 'triangle', f * 1.12);
    if (last) this.tone(f / 3, 0.14, 0.3, 'sine', f / 4.5);
  }

  launch(): void {
    this.tone(210, 0.11, 0.16, 'sine', 330);
  }

  /** A bucket is used up. */
  pop(): void {
    vibrate(12);
    this.tone(330, 0.16, 0.24, 'sine', 880);
    this.noise(0.05, 0.1, 2400);
  }

  tray(): void {
    this.tone(196, 0.16, 0.22, 'triangle', 147);
  }

  /** One slot left, or none. */
  warn(): void {
    const now = performance.now();
    if (now - this.lastWarn < WARN_GAP_MS) return;
    this.lastWarn = now;
    this.tone(440, 0.14, 0.14, 'sine', 440);
    this.tone(370, 0.2, 0.14, 'sine', 370, 0.15);
  }

  no(): void {
    this.tone(170, 0.09, 0.16, 'triangle', 150);
  }

  lose(): void {
    [330, 262, 196].forEach((f, i) => this.tone(f, 0.28, 0.2, 'triangle', f * 0.97, i * 0.16));
  }

  /** A seed, a cloud, a star lands. */
  sprinkle(): void {
    this.tone(1100 + Math.random() * 900, 0.05, 0.07, 'sine');
  }

  /** The mosaic becomes one postcard. */
  join(): void {
    vibrate(20);
    [262, 392, 523].forEach((f, i) => this.tone(f, 0.5, 0.09, 'sine', f * 1.01, i * 0.07));
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.42, 0.16, 'triangle', f, i * 0.09));
  }

  /** The postmark comes down: a dry slap on a heavy thud. */
  stamp(): void {
    vibrate([35, 30, 15]);
    this.noise(0.03, 0.4, 5200);
    this.noise(0.1, 0.4, 620);
    this.tone(150, 0.2, 0.7, 'sine', 48);
  }

  /** A place in the city's row fills up. */
  slot(): void {
    this.tone(660, 0.12, 0.14, 'triangle', 990);
  }

  /** All postcards of a city. */
  city(): void {
    vibrate([20, 60, 20, 60, 40]);
    [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.3, 0.13, 'triangle', f, i * 0.1));
    [523, 659, 784, 1047].forEach((f) => this.tone(f, 1.1, 0.08, 'triangle', f, 0.42));
  }

  // ---------------------------------------------------------------- synthesis

  private get ready(): boolean {
    return this.on && !this.asleep && this.ctx?.state === 'running';
  }

  private tone(freq: number, seconds: number, volume: number, type: OscillatorType, glideTo = freq, delay = 0): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(glideTo, t + seconds);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(volume, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(env).connect(this.out);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  private noise(seconds: number, volume: number, cutoff: number): void {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buffer;
    filter.frequency.value = cutoff;
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(this.out);
    src.start();
  }
}
