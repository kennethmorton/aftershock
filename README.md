# Aftershock

An earthquake has wrecked a candy store and you put it back in order, one section at a
time. A 3D browser game for phones and computers with thousands of real physics objects.

`docs/DESIGN.md` is the brief, built in milestones, risky parts first. So far there is
**milestone 1, the stress test**, and on top of it some mechanics to play with: picking up,
putting down and four powers. There are no shelves, orders or score yet. Milestone 2 waits
until the object budget has been picked from numbers measured on a real phone.

## Playing with it

| | Phone | Computer |
|---|---|---|
| Walk and look | left thumb, right thumb | WASD, mouse |
| Pick up | tap an item | click |
| Put down | tap it in the basket, then tap a place | right click |
| Empty the basket | Tip out | Q |
| Choose the target | the button at the top | the same, or T for what you are looking at |
| Powers | the four buttons | 1 to 4 |

**Reveal** shows the target variety through the mess. **Levitate** lifts everything but the
target out of a circle, and you can grab things out of the air. **Summon** pulls uncovered
targets into the basket. **Split** sorts the spheres in a circle by colour. Turn off
**Cooldowns** under **Test rig** to use them as often as you like.

## Running it

```sh
npm install
npm run dev      # play it; also prints an address for a phone on the same wifi
npm test         # the bakes, the physics, the playback
npm run build    # type-check and build into dist/
npm run stress   # the benchmark walk with no screen, for comparing physics changes
npm run bake     # drop everything again and save where it lands, into public/bake/
npm run single   # all of it in one HTML file, dist-single/aftershock.html
npm run deploy   # build and publish by hand
```

Run `npm run bake` after changing item shapes, the mix, the heaps or anything in `PHYSICS`.

## Measuring a phone

1. Turn off Low Power Mode. On an iPhone it caps the browser at 30 FPS.
2. Open the game, hold the phone sideways and open **Test rig**.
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
| `src/sim/hands.ts` | Grabbing, putting down, and the powers that move things. |
| `src/view/playback.ts` | Blends physics steps into smooth frames, a step and a half behind the worker. |
| `src/view/scene.ts` | Drawing. One InstancedMesh per variety, 46 of them. |
| `src/view/controls.ts` | Floating joystick, drag to look, WASD and mouse. |
| `src/view/pick.ts` | Works out which item a tap meant. |
| `src/engine.ts` | Ties those together. The benchmark and the soak. |
| `src/Play.tsx` | The basket, the target and the power buttons. |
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
