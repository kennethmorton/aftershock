# Aftershock

An earthquake has wrecked a candy store and you put it back in order, one section at a
time. A 3D browser game for phones and computers with thousands of real physics objects.

`docs/DESIGN.md` is the brief, built in milestones, risky parts first. This is
**milestone 3, the whole store**: 2,576 packaged pieces in 36 varieties, four sections with a
shelf each, coins, three upgrades and saving. The loose candy, the jars and the other powers
come later.

Milestone 1, the stress test, is still in the menu. Its question is still open: **the store's
object budget is a guess until somebody runs the benchmark on a real phone.** With dormant zones on it
peaks near 800 bodies, under the budget of 1,000, but wading straight through heaps can wake 200 to
350 pieces at once, over the budget of 150. If a phone struggles, `WRECK`, `DORMANT`
and the sizes in `SECTIONS` are what to turn down.

## Playing it

| | Phone | Computer |
|---|---|---|
| Walk and look | left thumb, right thumb | WASD, mouse |
| Pick up | tap a piece. Ones from your section win a close call | click |
| Magnet | the button. Grabs whatever is nearest, wanted or not | F |
| Drop what you did not want | Drop strays | Q |
| Sort | walk up to a shelf with something for it in the basket | the same |
| Place | drag a piece to its slot, or tap it and then the slot | the same, with the mouse |
| Leave the shelf | place everything, or Step back | the same, or S |
| Spend coins | walk up to the register | the same, then E |
| Change section | tap the progress box, top left | the same |

The camera looks down by itself at a heap you walk up to, until you drag the view up or down.
It leaves a captured mouse alone. The shelves work in portrait as well as landscape.

In the stress test, tap an item in the basket and then a place to put it down (right click on
a computer), or tip the whole basket out (Q). **Reveal**, **Magnet**, **Summon** and
**Split** are the four buttons, or 1 to 4. T targets what you are looking at.

## Saving

The game saves after every trip to a shelf, after spending, and when the page is put away. It
goes in local storage and not IndexedDB, which the brief asked for, because it has to be written
before a phone finishes closing the page. A save is about 50 KB and has every piece where it lay.

A save code is under 500 characters. It has the coins, the upgrades and what is on the shelves,
but not where the rest was lying, so that goes back to where the earthquake left it.

Both name pieces by number. **Changing the stock or its order (`SECTIONS`, `KINDS`,
`varietiesFor`) breaks every saved game,** so bump `VERSION` and `PREFIX` in `src/game.ts`.

## Running it

```sh
npm install
npm run dev      # play it; also prints an address for a phone on the same wifi
npm test         # the bakes, the physics, the rules, the saves
npm run build    # type-check and build into dist/
npm run stress   # the benchmark walk with no screen, for comparing physics changes
npm run bake     # drop everything again and save where it lands, into public/bake/
npm run single   # all of it in one HTML file, dist-single/aftershock.html
npm run deploy   # build and publish by hand
```

Run `npm run bake` after changing item shapes, the mix, the heaps, the furniture or anything in
`PHYSICS`. `node scripts/bake.ts store` does just the game.

## Measuring a phone

1. Turn off Low Power Mode. On an iPhone it caps the browser at 30 FPS.
2. Open the game, hold the phone sideways, and choose **Stress test and powers** in the menu.
   Then open **Test rig**.
3. **Run benchmark.** It walks the same path through 500 to 8,000 items in both layouts,
   about five minutes. Leave the page in front; hiding it ends the run. The screen stays on.
4. Untick **Dormant zones** and run it again. Both sets of rows are kept.
5. Pick the biggest load that held up, then **Soak** for ten minutes. Every lap starts from
   the same mess, so if the numbers slide it is heat.
6. **Copy** puts all of it on the clipboard as Markdown.

Red numbers miss the budget in the design doc. The walk is counted in physics steps, so
every device does the same work. Safari rounds its clock to 1 ms, so there trust the
average step time over the 95th percentile.

## Deploying

Every push is tested and built by `.github/workflows/deploy.yml`. On `main` it is also
published as a Cloudflare Worker at aftershock.kennymorton.com (set in `wrangler.jsonc`).

It needs one repository secret, `CLOUDFLARE_API_KEY`, holding an API *token* that can edit
Workers scripts on the account and Workers routes and DNS on the kennymorton.com zone. Add
`CLOUDFLARE_ACCOUNT_ID` if the token can see more than one account.

## Where things are

| | |
|---|---|
| `src/config.ts` | Every tuning number, and the performance budget. |
| `src/sim/world.ts` | The physics: the room, the player, dormant zones, what sleeps and when. No DOM. |
| `src/sim/worker.ts` | Runs it at a fixed 60 Hz off the main thread and posts back only what moved. |
| `src/sim/items.ts`, `stock.ts` | What the candy is, in the full store's proportions, and where it hangs before it falls. |
| `src/sim/hands.ts` | Grabbing, putting down, shelving, and the powers that move things. |
| `src/game.ts` | Coins, prices, what counts as finished, saves and save codes. |
| `src/sim/shelf.ts` | Where every piece on the shelves goes, and which slot a point belongs to. |
| `src/view/playback.ts` | Blends physics steps into smooth frames, a step and a half behind the worker. |
| `src/view/camera.ts` | The sorting view, the swing into it, and the automatic look down. |
| `src/view/shelf.ts` | Draws the furniture, the labels and the piece on the end of your finger. |
| `src/view/wrappers.ts` | What is printed on every variety. |
| `src/view/scene.ts` | Drawing. One InstancedMesh per variety, 46 of them. |
| `src/view/controls.ts` | Floating joystick, drag to look, WASD and mouse. |
| `src/view/pick.ts` | Works out which item a tap meant. |
| `src/engine.ts` | Ties those together. The benchmark and the soak. |
| `src/Store.tsx` | The game's screens: progress, picking a section, the register, the menu. |
| `src/Sort.tsx` | The basket, and dragging out of it. |
| `src/Play.tsx` | The stress test's basket, target and power buttons. |
| `src/App.tsx` | The readout, the panel, the results table. |

## Things that are easy to break

All of these were learned the slow way, against Rapier 0.21.

- **Never put part of a touching group to sleep.** If some of a heap sleeps while the rest is
  awake, Rapier loses contacts and pieces sink through the floor. `hush()` and `rest()` both
  work on whole groups for this reason. The few that still get lost are given a new body.
- **Rapier wakes a heap when a body in it appears, vanishes or changes type.** Without
  `hush()`, dormant zones cost more than they save, and a baked store wakes up on load.
- **One rattling piece keeps its whole heap awake.** Taffy will creep along the floor at 2 cm/s
  for ever. `settle()` is what stops it.
- **Asleep is cheap, not free.** The price is contact pairs, and `lengthUnit` sets how many
  there are. At its default of 1, a sleeping pile of 8,000 cost over 20 ms a step
  whenever the player moved.
- **Dormant zones are three rings, not two.** Between live and gone, items are pinned in place,
  so the edge of a pile does not slump into the hole.
- **The player's capsule is sunk into the floor** so its straight side meets the candy. With the
  round end down, it crushes things underneath.
- **Anything taken out of a heap has to wake what is round it.** Neighbours may be pinned or
  not in physics at all, and those hang in the air where they were. `stir()` brings them back.
- **Wrappers and labels are painted once,** so the font has to be loaded before the first store
  is. The engine waits for it, but not for long.
- **A shelf has its own directions,** x along it and z out of its front, and two of them are on side
  walls. `toWorld()` and `toLocal()` are the only way across.
- **A piece being dragged is a stand-in** drawn by the page. The real one is with the worker, and
  the stand-in only goes once the real one has turned up in the same place.
