export type Tier = 'low' | 'medium' | 'high';
export type QualitySetting = Tier | 'auto';

export interface Quality {
  /** Cap on device pixels per CSS pixel for the 3D canvas. */
  maxPixelRatio: number;
  msaa: number;
  shadowSize: number;
  /** Ambient occlusion samples per pixel; 0 = off. */
  aoSamples: number;
}

export const QUALITY: Record<Tier, Quality> = {
  // Smooth outlines are the look of the game, so even the lowest tier keeps its antialiasing.
  low: { maxPixelRatio: 1.5, msaa: 4, shadowSize: 1024, aoSamples: 0 },
  medium: { maxPixelRatio: 2, msaa: 4, shadowSize: 1024, aoSamples: 6 },
  high: { maxPixelRatio: 2, msaa: 4, shadowSize: 2048, aoSamples: 12 },
};

const DOWN: Record<Tier, Tier> = { high: 'medium', medium: 'low', low: 'low' };

/**
 * Picks a lower tier when frames stay slow. Only ever steps down: bouncing between tiers would
 * be more noticeable than either one.
 */
export class FrameWatch {
  private frames = 0;
  private slow = 0;

  constructor(
    public tier: Tier,
    private budgetMs = 24,
    private window = 90,
  ) {}

  /** Feed every frame's delta. Returns the new tier when it changes. */
  push(deltaMs: number): Tier | null {
    // Long gaps are a hidden tab, a level load or a debugger, not a slow GPU.
    if (deltaMs > 120) return null;
    this.frames++;
    if (deltaMs > this.budgetMs) this.slow++;
    if (this.frames < this.window) return null;
    const tooSlow = this.slow / this.frames > 0.6;
    this.frames = this.slow = 0;
    if (!tooSlow || this.tier === 'low') return null;
    this.tier = DOWN[this.tier];
    return this.tier;
  }
}

export const parseQuality = (v: string | null): QualitySetting | null =>
  v === 'low' || v === 'medium' || v === 'high' || v === 'auto' ? v : null;
