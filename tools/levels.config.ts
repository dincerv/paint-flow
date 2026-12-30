/**
 * The level plan: one entry per level, in play order. `npm run levels` turns this into
 * src/levels/generated/*.json. Knobs not listed here (columns, disorder) follow the
 * difficulty curve in tools/lib/build.ts.
 */
export interface LevelPlan {
  art: string;
  name: string;
  location: string;
  chapter: string;
  size: number;
  /**
   * Bullet colors to look for ('#rrggbb'); each then becomes the average color of its tiles.
   * Leave out to use the picture's own dominant colors.
   */
  palette?: string[];
  /** How many colors to look for when there is no palette. */
  colors?: number;
  /** What the player does with the picture's finishing touch (public/levels/<name>.finish.png). */
  finish?: string;
  hard?: boolean;
  /** Aim for this first-try win rate (0..1) of an attentive player, see BuildInput. Leave out for the default queue. */
  winRate?: number;
  /** Column (1-based) whose first two buckets trade places, for a level that would open on a single color. */
  swapFront?: number;
  minRegion?: number;
}

const PARIS = 'Paris, France';
const ISTANBUL = 'Istanbul, Türkiye';
const TOKYO = 'Tokyo, Japan';

const paris = (art: string, name: string, size: number, colors: string, finish: string, hard = false, winRate?: number): LevelPlan => ({
  art: `art/paris/${art}.svg`, name, location: PARIS, chapter: PARIS, size, palette: colors.split(' '), finish, hard, winRate,
});
const istanbul = (art: string, name: string, size: number, colors: string, finish: string, hard = false, winRate?: number): LevelPlan => ({
  art: `art/istanbul/${art}.svg`, name, location: ISTANBUL, chapter: ISTANBUL, size, palette: colors.split(' '), finish, hard, winRate,
});
const tokyo = (art: string, name: string, size: number, colors: string, finish: string, hard = false, winRate?: number): LevelPlan => ({
  art: `art/tokyo/${art}.svg`, name, location: TOKYO, chapter: TOKYO, size, palette: colors.split(' '), finish, hard, winRate,
});

// Levels 1–10 are the tutorial: small grids, 2–3 colors. Every 5th level is Hard.
export const LEVEL_PLAN: LevelPlan[] = [
  paris('croissant', 'Croissant', 12, '#a8dcf5 #f2a93b #a0561f', 'Sprinkle the almonds'),
  paris('baguette', 'Baguette', 12, '#e8544e #f4bc5c', 'Sprinkle the seeds'),
  paris('macaron', 'Macaron', 12, '#34408f #f27ba0 #fff4d6', 'Add the sprinkles'),
  paris('coffee', 'Café au Lait', 12, '#fffaf0 #3f9e6a #5b3421', 'Add the latte hearts'),
  paris('love-lock', 'Love Lock', 12, '#4aa3df #d92b45 #ffd23f', 'Fill it with love', true, 0.85),
  { ...paris('eiffel', 'Eiffel Tower', 18, '#8fd0f5 #4a3b5c #6cbf6a', 'Add the clouds'), swapFront: 1 },
  paris('arc', 'Arc de Triomphe', 18, '#5bb4ec #fbeccb #3e4a6e', 'Add the flag and clouds'),
  paris('louvre', 'Louvre Pyramid', 18, '#5bb4ec #2e3f7a #fff0cf', 'Add the clouds'),
  paris('windmill', 'Montmartre Windmill', 18, '#2d1b55 #ffd54a #f2453a', 'Light up the stars'),
  paris('eiffel-night', 'Eiffel Tower by Night', 18, '#14213d #f5a623 #fff6d5', 'Light up the stars', true, 0.75),

  istanbul('simit', 'Simit', 18, '#1d8799 #eda240 #7a3a14 #fff2d6', 'Sprinkle the sesame', false, 0.9),
  istanbul('tea', 'Turkish Tea', 18, '#3d8fd6 #a61e14 #ffffff #f2b631', 'Add sugar and steam'),
  istanbul('nazar', 'Evil Eye Bead', 18, '#ffc533 #1a3a9c #ffffff #3a9be0', 'Make it sparkle'),
  istanbul('tulip', 'Tulip', 18, '#c4e8fb #5cb83c #96142c #e8283c', 'Sprinkle the dew'),
  istanbul('galata', 'Galata Tower', 18, '#56aee6 #efd6a6 #c8463a #33365e', 'Add clouds and seagulls', true),
  istanbul('maidens-tower', "Maiden's Tower", 22, '#ffb45a #2a63b8 #fffaf0 #2b2d4a', 'Let the seagulls fly'),
  istanbul('balloons', 'Cappadocia Balloons', 22, '#d4f0fc #c98552 #3a2440 #d8283a #ffb02e', 'Add the clouds'),
  istanbul('bridge', 'Bosphorus Bridge', 22, '#ffa95e #4a8fd4 #231a3a #fff3b0 #7c4a8c', 'Light up the bridge'),
  istanbul('hagia-sophia', 'Hagia Sophia', 22, '#7cc4f0 #e58e70 #4f9f4c #fff4de #55708f', 'Plant the tulips'),
  istanbul('blue-mosque', 'Blue Mosque at Sunset', 22, '#f27d92 #fdeccb #25284a #4470b0 #ffb878', 'Hang the lights', true),

  tokyo('sushi', 'Sushi', 22, '#8fd3e8 #f2703a #ffffff #8a4a26 #1f2f28', 'Sprinkle the sesame'),
  tokyo('onigiri', 'Onigiri', 22, '#ff8a6b #ffffff #1f2f28 #3f63b8', 'Give it a face'),
  tokyo('lucky-cat', 'Lucky Cat', 22, '#ffffff #2fa39a #e0352d #f9b52c', 'Shower it with coins'),
  tokyo('torii', 'Torii Gate', 22, '#7cc8f2 #e8402a #4caa4c #2a2230 #f6e6bc', 'Let the petals fall'),
  tokyo('fuji', 'Mount Fuji', 22, '#33407f #5cb8ec #8de0d8 #ffffff #3f8f4f', 'Add clouds and a boat', true),
  tokyo('sakura', 'Cherry Blossoms', 28, '#3a9ee0 #ffe0ec #4a2a22 #ff9cc0 #d63a78', 'Scatter the petals'),
  tokyo('pagoda', 'Pagoda', 28, '#8fd0f5 #2f3550 #fff4dc #4caa4c #d8402f', 'Hang the lanterns'),
  tokyo('tokyo-tower', 'Tokyo Tower', 28, '#4fb0e8 #ffffff #f04a2a #1f2a4a #b0e070', 'Switch on the lights'),
  tokyo('bullet-train', 'Bullet Train', 28, '#58b4ea #ffffff #3d4a9a #a8dc5a #1b2340 #e8452f', 'Add clouds and speed'),
  tokyo('fuji-sunrise', 'Fuji at Sunrise', 28, '#ff9a3c #2e2457 #ffd85a #e02a2a #e8609a #ffffff', 'Let the birds fly', true),
];
