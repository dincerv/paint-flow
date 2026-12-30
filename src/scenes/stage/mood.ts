/** Colors behind the table for one chapter. The table and its light are the same everywhere. */
export interface Mood {
  /** Sky at the top and at the horizon. */
  sky: [number, number];
  sun: number;
  /** Hills from far to near. */
  hills: [number, number, number];
  landmark: 'eiffel' | 'mosque' | 'fuji';
  /** One tone only: a paper cut-out, never competing with the picture on the table. */
  landmarkColor: number;
}

const PARIS: Mood = {
  sky: [0xd6e6ea, 0xf8ead9],
  sun: 0xfff4e0,
  hills: [0xdcdccb, 0xcbd3bb, 0xbdc9ad],
  landmark: 'eiffel',
  landmarkColor: 0xe3d3c4,
};

const ISTANBUL: Mood = {
  sky: [0xf3d9cf, 0xfcead4],
  sun: 0xfff3dc,
  hills: [0xe6cfc6, 0xd3c6c9, 0xb9c8cc],
  landmark: 'mosque',
  landmarkColor: 0xe9cdc0,
};

const TOKYO: Mood = {
  sky: [0xdbe2f0, 0xfbe6e4],
  sun: 0xfff2ea,
  hills: [0xdfd6dc, 0xd0d6cd, 0xbfcdbc],
  landmark: 'fuji',
  landmarkColor: 0xc9d0e0,
};

export const MOODS: Mood[] = [PARIS, ISTANBUL, TOKYO];

/** The album page of each city: there the scenery is all there is to see behind the cards, so it may be livelier. */
const ALBUM: Mood[] = [
  { ...PARIS, sky: [0x86cdf6, 0xffe2b0], sun: 0xfff3c4, hills: [0xb5dba2, 0x9dd193, 0x86c583] },
  { ...ISTANBUL, sky: [0xffb99f, 0xffe1a6], sun: 0xfff4cc, hills: [0xf0a08c, 0xc7a0bd, 0x7cc3dc] },
  { ...TOKYO, sky: [0xa3b6f5, 0xffcbd9], sun: 0xfff1e2, hills: [0xf7b1c6, 0xc9b9e6, 0x9bd1a4] },
];

export const moodFor = (chapter: number, album = false): Mood => (album ? ALBUM : MOODS)[((chapter % MOODS.length) + MOODS.length) % MOODS.length];
