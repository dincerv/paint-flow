# Paint Flow

Hybrid-casual conveyor puzzle × color-by-number. A mosaic of colored tiles covers a postcard. Buckets ride a belt
around it and suck in the outermost tile of each row/column they pass, if it has their color.
When all tiles are off, the player adds the finishing touch by hand (sesame on the simit, clouds
around the Eiffel Tower) and collects the postcard.

## Run

```bash
npm install
npm run dev        # http://localhost:5173, also on your network (see below)
npm test           # Vitest: core rules, pipeline, solver, every shipped level is solvable
npm run typecheck  # app + tools
npm run build      # production bundle in dist/
npm run preview    # serves dist/ on http://localhost:4173, also on your network
```

**On a phone:** same Wi-Fi as the computer, then open the `Network:` address that `npm run dev` prints, such as
`http://192.168.1.38:5173/` (`?level=5` works too). On a Mac `ipconfig getifaddr en0` prints the number, which can change
when you join the network again. `localhost` on the phone is the phone itself. `server.host` in `vite.config.ts` opens
both servers to the network, so no `--host` is needed. Every address keeps its own progress.

## Phone app (Capacitor)

`ios/` and `android/` are the app projects. They show the same web build, so the game itself lives in `src/` only.

```bash
nvm use            # Node 24 (.nvmrc); the Capacitor commands refuse older ones, all others also run on 22
npm run app        # build and copy it into both projects: after every change, before running the app
npx cap open ios       # needs Xcode 27; pick your phone and press Run
npx cap open android   # needs Android Studio 2026.1.4 or newer
```

Android without opening Android Studio, with the phone on USB and USB debugging allowed:

```bash
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
cd android && ./gradlew installDebug
```

- `capacitor.config.ts` has the app id. It is final once the first build has been uploaded to a store.
- Portrait only. The iOS project is for iPhone (iPads run it as an iPhone app). iPad support can be added later but
  not taken away again.
- iOS 16 and Android 8 or newer. `build.target` in `vite.config.ts` keeps the code readable for the oldest iPhones.
- In the app progress is kept by the phone (Preferences), vibration on iPhones goes through Haptics, Android's back
  button leads from a level to the album and from there out of the app (`BootScene.wirePhone`).
- `ios/App/App/PrivacyInfo.xcprivacy` tells Apple why the app uses the settings storage. New plugins may need a line there.
- `npm run icons` renders the pictures in `art/app/` to the app icon and launch screen of both projects, and to
  `play-store-512.png` for the store page. The stamp itself is a small 3D scene, `art/app/stamp.html`; how to change it
  is written at its top.

## Level pipeline (M2)

```bash
npm run levels                          # build all levels in tools/levels.config.ts
npm run levels -- --only 6,25           # rebuild some levels (1-based)
npm run generate-levels                 # rebuild every level that has a picture, with a detailed check
npm run generate-levels -- --check      # only report, write nothing
npm run art                             # drawings in art/ → public/levels/*.png (skips existing; -- --force)
npm run solve                           # re-prove every generated level, print difficulty
npm run art:preview -- art/tokyo/fuji.svg --size 22 --colors 5 --out .preview/fuji.png
```

### Pictures on the tiles

`public/levels/<name>.png` (or .jpg, .webp) is the picture of the level called `<name>`; the names, grid
sizes and starting colors are in `tools/levels.config.ts`. Square, 1024×1024 is ideal; anything else is
center-cropped. To use your own: drop the file in, run `npm run generate-levels`, done.

- Every pixel votes for its nearest bullet color, the majority takes the cell, counts are rounded to
  multiples of 10, and each bullet color becomes the average color of its tiles, so bucket and tiles match.
- The level JSON gets `image`. Without a picture (or if it cannot be loaded) tiles show their flat bullet color.
- `public/levels/<name>.finish.png` is the **finishing touch**: a transparent layer of the same size. Every
  separate shape in it is one piece. Up to 12 pieces are placed one by one, more are sprinkled. The text
  comes from `finish` in the config. Without this file the level simply ends. **Replacing a picture with
  your own? Replace or delete its `.finish.png` too**, or the old clouds land on the new picture.
- In `art/**.svg` the finishing touch is the last group, `<g id="finish">`; `npm run art` splits it off.

**No picture → art straight to a grid:** resize to N×N (nearest for pixel-art PNGs, area for SVG) → k-means in Lab
color space → merge specks smaller than `--min-region` → void the corner cells so the total is a
multiple of 10 → move a few boundary cells so every color count is a multiple of 10 → queue.

**Queue generator** (`src/core/queuegen.ts`): splits each color into 10/20/30/40 buckets, orders
them by when their cells become reachable from outside ("peel layers"), scrambles by `disorder`,
deals round-robin into columns.

**Solver** (`src/core/solver.ts`): greedy first; if that fails, a bounded depth-first search over
launch decisions. Unsolvable queues are rejected and re-rolled. Difficulty 0–100 blends how often
a sensible-but-imperfect random player loses, tray pressure and color count. Hard levels keep
the hardest of several solvable candidates. See `tools/levels-report.md`.

**Difficulty curve** (`tools/lib/build.ts`): levels 1–5 are 12×12 with 2 columns, 6–15 have 3
columns, then 4. Levels 1–15 have 3 tray slots, the bigger boards from 16 on have 4; the tray size is
the main difficulty knob. The Hard levels 5 and 10 have 2, because their pictures are so simple that no
queue fills 3. Disorder ramps up with the level number. Every 5th level is Hard: a near-random
queue (disorder 0.9), keeping the hardest of 8 solvable candidates.

**One level too hard or too easy?** Set `winRate` in `tools/levels.config.ts` (0.9 = an attentive player wins
9 of 10 first tries). The builder then tries 24 queues and keeps the closest one on which watching the colors
clearly beats tapping at random. Levels 5, 10 and 11 use it.
`swapFront: 1` swaps the first two buckets of column 1, so that a level does not open on a single color. Level 6 uses it.

**Art** lives in `art/<chapter>/*.svg` (viewBox `0 0 1080 1080`). `.preview/pictures.png` is a contact
sheet of every built level (finished + pale).

## Playing

- **Tap** a bucket at the front of a column, or in the tray, to send it round the belt. It sinks in while pressed
  and leaves when you let go.
- **Preview:** point at a bucket with the mouse, or rest a finger on it. The board marks the tiles it would
  peel: they glow, rise and beat softly while the rest steps back. One line in a strip of its own between the conveyor and the BELT row
  (`INFO_Y`) says how it ends ("Peels 14/20 · 6 left", "20/20 · Clear!"). Letting go does not send it.
  `forecast()` in `src/core` runs the real rules on a copy of the game, assuming nothing else is tapped.
- **Tray:** a dashed outline with a dot in a free slot means a bucket on the belt will come back to it (`landings()`);
  buckets that will run empty on the way do not count. The caption TRAY never changes. A small badge of fixed size at
  the right edge of that row (`Tag`) warns: "Full soon" = what is in the tray plus what is coming back fills it, "1 left",
  "Full". The frame breathes amber, and red when it is full. This goes by the length of the tray. A preview shows what
  the tray would look like; only a real change makes a sound. The 6 slots after a rescue need the room, so there the
  badge sits one row up.
- **Below the third bucket** of a column: a colored dot per bucket; Hard levels only show how many ("+4").
- **Tempo:** while no bucket on the belt has anything to peel nearby, the belt runs `IDLE_SPEED` times
  faster; with a full tray it never hurries. The rules count stations, not time, so this changes nothing else.
- **Home stretch:** with 15% of the tiles left (`FINALE_SHARE`) the belt runs 1.22× and its direction marks turn to brass.
  The last six tiles come off with more light, a fuller sound and a tiny tap of vibration.
- **The end of a level** (`GameScene.onWin`): light runs from the last tile over the board, the frame turns into a white
  border and the card rises to face the player as one sheet (`Board.join`). A finger shows the finishing touch, which takes
  2 to 4 seconds and ends by itself. Then the postmark lands on the card, and below it `winSheet.ts` shows the city's row
  ("Paris 4/10") with the new stamp dropping into its place, and the next postcard under its tiles with `Next Postcard`.
  Hard levels get a red and gold seal instead of the postage stamp (`stamps.ts`); the 10th postcard brings the city's seal.
- **Album** (`MapScene`, behind `<`): one tab per city, `Paris (4/10)`. It is also the level select, with the same lock rule.
  A collected postcard shows its picture and postmark; tap it for a closer look, or to play it again.

### Dev controls

| Input | Action |
| --- | --- |
| `?level=3` | jump straight into level 3 |
| `?autoplay=1` | the greedy autoplayer plays |
| `?quality=low` | force a graphics tier: `low`, `medium` or `high` |
| `A` | toggle autoplay |
| `R` / `N` / `P` / `M` | restart / next / previous level / back to the map |
| `window.paintFlow.getState()` | inspect the simulation (dev builds only) |

## Structure

```
src/core/      pure TypeScript game logic, no Phaser imports (unit-tested)
  types.ts     Level, Bucket, GameState, GameEvent
  level.ts     parse + validate levels (incl. ammo == cells invariant)
  track.ts     belt stations and the inward "ray" each station looks along
  sim.ts       createGame / tapQueue / tapTray / step
  autoplay.ts  greedy policy (tests, dev autoplay, baseline for the M2 solver)
  forecast.ts  what a bucket will do if it is sent now; stations until the next hit
  solver.ts    proves levels solvable, scores difficulty
  queuegen.ts  bucket queue generator
src/levels/    generated level JSON (npm run levels)
src/game/      progress: collected postcards and the day of each, saved via services/storage. Damaged saves are read
               as far as they make sense, otherwise the game starts fresh
src/services/  storage interface: localStorage in a browser, Capacitor Preferences in the phone app
src/utils/     feedback.ts: every sound (Web Audio, no files) and vibration, one method per thing that happens.
               `vibrate()` in it is the only call to the device (Capacitor Haptics in the iPhone app)
               analytics.ts: what players do, see below
src/scenes/    Boot → Map (album and level select) → Game
  view/        2D: layout, theme, buttons, dialogs, thumbnails, stamps, the sheet after a win (Phaser, transparent canvas on top)
  stage/       3D: walnut table, belt, tiles, buckets, particles, backdrop, finishing touch (three.js, canvas behind)
scripts/       generate-levels: all pictures → levels
tools/         levels.config, build-levels, render-art, solve, preview + lib/ (match, quantize, render)
public/levels/ pictures on the tiles and their finishing touches
art/           SVG sources of the postcards
```

## How the simulation works

- **Ticks.** One tick moves every belt bucket one station. The scene runs ticks on a fixed
  timestep (a loop takes `LOOP_SECONDS`, whatever the board size) and interpolates sprites
  between stations, so the belt looks smooth at any frame rate.
- **Track.** 4N+4 stations. Buckets enter at the bottom-left corner and go clockwise: up the
  left side, along the top, down the right side, back along the bottom. Corners never fire.
- **Firing.** At each side station the bucket looks inward for the first unpainted cell
  (painted and void cells are transparent). Same color → paint it, −1 ammo. Else that line is blocked.
- **Pop / tray / lose / win.** 0 ammo → pop. Back at the entry with ammo → first free tray slot;
  no free slot → lose. All cells painted → win.
- **Rescue.** Once per attempt a lost game can go on where it stopped: `rescue()` adds 2 tray slots
  (`RESCUE_SLOTS`) and the bucket that did not fit takes the first one.
- **Belt capacity** counts buckets on the belt plus buckets waiting to enter. A tapped bucket
  enters once the entry has `entrySpacing` stations of room, so rapid taps queue up neatly.
- **State is plain data** (structuredClone-able) and fully deterministic, which is what the
  M2 solver needs.

## Level format

```jsonc
{
  "id": "m1-01", "name": "Pyramids of Giza", "location": "Egypt",
  "size": 12,
  "palette": ["#7cc6f2", "#f2b950"],
  "grid": [".0000000000.", "..."],   // size rows of size chars: digit = palette index, '.' = void
  "queue": [[{ "color": 0, "ammo": 20 }]], // 2–4 columns, index 0 = front
  "beltCapacity": 5,
  "traySlots": 3,
  "image": "levels/simit.png",             // optional: picture on the painted tiles
  "finish": { "image": "levels/simit.finish.png", "label": "Sprinkle the sesame" } // optional
}
```

**Void cells.** With 10/20/30/40 buckets, every color's cell count must be a multiple of 10, and
12×12 = 144 isn't. Void cells (`.`) solve this: they're never painted and are transparent to
rays. The pipeline voids corner cells (rounded postcard corners) and recolors a few boundary
cells to hit multiples of 10. Transparent pixels in source images also become voids.

On screen a void cell is open from the start: a first glimpse of the picture in each corner.

**Words.** The rules and the level data (`src/core`, `src/levels`) say *paint* and *painted*. What the player sees is
the reverse: a cell that gets "painted" loses its tile. Only the presentation knows about tiles.

**Paint.** Level colors are averages of the picture, shade included. `paints()` in `theme.ts` cleans them for the
screen, for buckets, tiles and dots alike: white becomes a warm white, yellow a sunny one, the rest a little fresher.
Always go through it, never through `level.palette` directly. The level data stays as it is.

**Tiles.** A cell that is not done yet is covered by a tile in the clean color of its bucket. Tiles a bucket could hit
right now are a little lighter and higher and have a thin contour, so the outer wall shows at a glance; the others are
not darkened, and there are no dots. Groove and contour are worked out from the color (`tileEdge()`): soft gray for
white, amber for yellow (dark yellow would be olive), a deeper tone of its own for the rest, deepest where two colors
meet. `src/levels/levels.test.ts` checks this for every palette, and also that neighboring colors differ clearly and
that paint, pictures and corners of all levels are right.

## Look

A dark walnut table under a pastel landscape, so the postcard, the paint and white buckets stand out. One place for
all colors: `src/scenes/view/theme.ts`; the landscape per city: `stage/mood.ts`. The light adds up to 1 on
anything that faces up, so a color in `THEME` is the color on screen.

- **The landscape** lies on the table like a postcard: cream and brass border, round corners, soft shadow. The table's
  shader draws that edge in screen space (`walnut()` in `table.ts`), so it fits every window and city.
- **Raised or cut in:** the belt has thick rounded rails; tray slots and queue lanes are real openings in the
  table (`table.ts`), so their depth comes from geometry and shadow.
- **Tiles** (`board.ts`) are one instanced mesh with one material. When a bucket takes a tile, its place opens at once
  and the picture comes up; `particles.ts` carries the tile in an arc into the mouth of the moving bucket (140 to 180 ms),
  with one plain tapering tail so the eye can follow it.
  The number drops when it arrives, and a full bucket waits for its last tile before it pops. Tiles are not lit: the
  shader writes the exact colors plus shape and shadows, and marks them with alpha 0 so `post.ts` leaves them alone.
  Open cells have no shape at all, so they join into one picture without a grid. After the last tile `Board.join` lays a
  single sheet over them; from then on the card moves as a whole, and the finishing touch lies on it.
- **Numbers** are one text per bucket on the canvas in front. `Stage.update()` moves the camera and the tiles first, then
  the numbers are placed, then `Stage.render()` draws; in any other order they trail their buckets by a frame.
  That canvas knows no depth, so `BucketView.placeLabel()` hides a number while another bucket passes in front of it.
- **Hops** (`BucketView.follow()`): a tapped bucket keeps its size and leaves at once, the next one in the lane moves up
  70 ms later. One hop per trip, also if its goal changes in the air. `Layout.route()` keeps every hop clear of the TRAY
  caption. Empty buckets ride on with the belt until they are gone, so the next one never runs into them. In the air a
  bucket has one shadow, the one cast by the light.
- **Buckets** (`buckets.ts`) are matte with painted-on reflections; shade on white paint is cool gray.
- No bloom, HDRI, normal or displacement maps, no color grading.

## Ready for a web view

`dist/` needs no network: relative paths, system fonts, generated sound, all pictures in the bundle. The page
respects the safe areas, never scrolls, and turns off text selection and the long-press menu. In the
background the game loop and the sound stop (`BootScene.wireFeedback`). The mute button silences the sounds; vibration
stays, and does nothing where the browser has none (iOS Safari).

## What players do

`Analytics.track` (`src/utils/analytics.ts`) hears every event below. It writes to the console and to a summary on the
device, `localStorage['paintflow:analytics']`: `totals` per event and the latest 100 events with level and time. Nothing is
sent. An analytics SDK or an ad layer is called from `track` later. The autoplayer is not counted.

| Event | When |
|---|---|
| `level_start` | a level opens, also by restart, `Try again` and `Next Postcard` |
| `level_complete` | the last tile is off |
| `level_fail` | the tray is full, with `uncovered` in %; also if the player then continues |
| `continue_used` | `Continue +2 slots` |
| `album_open` | from a level to the album, not at launch and not between its tabs |
| `replay_level` | a collected postcard is played again from the album; a `level_start` follows |

## Roadmap

- [x] **M1**: core logic + unit tests + playable web prototype with 3 levels
- [x] **M2**: image-to-level pipeline, solver, 30 generated levels, progression / level select
- [x] **M3** (light): end of a level, sounds and vibration, album with city seals. Left out on purpose for now: coins,
  boosters, daily reward / challenge
- [ ] **M4**: Capacitor projects for iOS (not built yet) and Android (runs on the emulator); ads / IAP / analytics services
  (mocks first)
- [ ] **M5**: polish, sound / haptics settings, privacy policy, store listing
