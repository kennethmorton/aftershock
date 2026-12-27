# Aftershock

An earthquake has wrecked a candy store and you put it back in order. A 3D browser game for phones and computers with thousands of real physics objects.

`docs/DESIGN.md` is the brief, built in milestones, risky parts first. This is **milestone 6, the last
one, changed after two rounds of playtests**: 3,262 packaged pieces in 84 brands of seven kinds, 54 racks
with 322 slots, in a store with aisles, corners and things on the walls, plus 1,200
jawbreakers for ten jars, money, goals, eleven upgrades, fifteen repairs and saving. Of the wands in the brief,
Levitate became the magnet, Reveal and Summon are the X-ray and "Come here" at the register, and Split is Split.

Milestone 1, the stress test, is still in the menu. Its question is still open: **the store's
object budget is a guess until somebody runs the benchmark on a real phone.** With dormant zones on it
peaks near 930 bodies, under the budget of 1,000, but wading straight through heaps can wake 150 to
300 pieces at once, and running through the jawbreakers up to 520, over the budget of 150. If a phone struggles, `WRECK`, `DORMANT` and `STACK`
are what to turn down.

## How it plays

**The racks say what kind of candy they take,** with a picture and a word, and nothing more. Which
brand goes in which slot is up to the player, and nothing says what kind a goofy name is.

- The wrong kind for a rack bounces back.
- The first piece in an empty slot *claims* it. The slot gets that brand's label, and from then on
  takes nothing else.
- A slot is small, one good-looking face of candy, so every brand gets several of them: three to
  five, set by `STACK`. They can be anywhere on the racks for its kind.
- Every slot of a kind holds the same, and a brand's share of them holds exactly all of it. So
  however the slots are given out, nobody can paint themselves into a corner. A test tries.

Nobody is told how to play. Somebody new is shown where their thumbs go, or which keys, and each of those goes away as
soon as they have done it (`teach` in `src/engine.ts`). A rack that turns something down says what it does take.

Goals pay once each. The first one not done is always on screen, and the last three in `GOALS` stay
secret until they happen. Conveniences are bought: stacking the basket, showing only what fits the
shelf, outlining more of the same, being pointed to the right shelf, the magnet, seeing one brand through
everything, and calling it over. Those last two and the outline look for whatever was picked up last.
Tapping a label on a rack changes that, which is how to find the last few of something.

**The jawbreakers go in jars.** There are ten sorts, which look like five: Plinks have their little picture
filled in, Plonks only have the outline. They lie in three spills (`SPILLS`) and are carried in a cup of their own, so
the basket stays free. Tapping a jar from close by pours the whole cup into it. The wrong ones land back on the
floor, which costs nothing but patience. Like the slots, a jar belongs to whatever goes in it first.

The jars have lids on until a bowl of 20 has been filled by hand. That is meant to be miserable. Only then does the
register sell the scoop, which picks up whatever is nearest, and Split, which sorts a whole spill by colour. Its second level
tells Plinks from Plonks, and is the most expensive upgrade there is.

**The store is broken too.** Each thing in `REPAIRS` has a price tag hanging by it, and is paid for on the
spot. Every repair puts $1 on what a full slot pays, and every third one is a star, which puts $1 on every
piece. So money goes on being faster now or on earning more later. Gary comes back in three parts, in order.
Then the register will sell him a golden top hat, which does nothing. When the last piece is put away
there is a small aftershock, and the hat slips.

Prices are balanced so that somebody who always buys the cheapest thing gets the hat with a few percent
of the candy to go. A test plays that through. Somebody who never repairs anything could not afford it all by the end,
so when the last piece goes in, the insurance pays whatever is missing (`insured` in `src/game.ts`).

| | Phone | Computer |
|---|---|---|
| Walk and look | left thumb, right thumb | WASD, mouse |
| Pick up | tap a piece | click |
| Sort | walk into a shelf with something in the basket | the same |
| Place | drag a piece to a slot, or tap it and then the slot | the same, with the mouse |
| Move to the rack beside it | tap that rack | the same |
| Leave the shelf | empty the basket, or Step back | the same, or S |
| Tip the basket out | Tip out. With a piece tapped, Drop it | Q |
| Spend money | walk up to the register | the same, then E |
| Fix something | walk up to its price tag, then the button, or tap the tag | the same, or E |
| See the goals | tap the goal, top left | the same, or G |
| Pour the jawbreakers out | tap a jar, or the bowl. Tap the cup to tip it on the floor | click |
| Magnet, X-ray, Summon, Scoop, Split, once bought | the buttons | F, R, C, V, X |

The camera looks down by itself at a heap you walk up to, until you drag the view up or down.
It leaves a captured mouse alone. The shelves work in portrait as well as landscape.

In the stress test, tap an item in the basket and then a place to put it down (right click on
a computer), or tip the whole basket out (Q). **Reveal**, **Magnet**, **Summon** and
**Split** are the four buttons, or 1 to 4. T targets what you are looking at.

## Saving

The game saves after every trip to a shelf or a jar, after spending, and when the page is put away. It
goes in local storage and not IndexedDB, which the brief asked for, because it has to be written
before a phone finishes closing the page. A save is about 80 KB and has every piece where it lay.

A save code is about 1,300 characters. It has the money, the upgrades, the repairs, the goals, which slot and jar is whose
and what is in them, but not where the rest was lying, so that goes back to where the
earthquake left it.

Both name pieces, slots and goals by number. **Changing the stock, the shelves or their order
(`SHELVES`, `STACK`, `KINDS`, `varietiesFor`) breaks every saved game,** so bump `VERSION` and
`PREFIX` in `src/game.ts`. New goals are safe at the end of `GOALS` and nowhere else; the last thing in each says which goal it is
suggested after. New repairs go at the end of `BROKEN`, and there is no room for a sixteenth.
Saves and codes from before there were repairs or jawbreakers open as they were, with everything broken and all of those
on the floor. That works because the jawbreakers come after everything else in `varietiesFor`, and the bake drops them last.
Saves from before the 54 racks (version 2) keep their money and upgrades and get a fresh earthquake.

## Losing the browser

iPhones only let films fill the screen, so there the way to be rid of the tabs is Share, then Add to Home Screen. The opening
card says so, before there is a game to lose: **the home screen keeps its own save**, and a save code is how to move one.
Anything that can fill the screen has a switch for it in the menu instead. `public/manifest.webmanifest` and the icons beside
it are for the home screen.

## Sound

Everything is made on the spot, with no recordings. `audio.ts` has the noises and the mixer, with a limiter on the end so that a
lot at once does not crackle. `ambience.ts` has what goes on by itself: footsteps, wrappers and jawbreakers being waded
through, going by how many pieces the physics moved, the lamps, and the wind where the window was. The radio in the store knows three songs.

What a piece sounds like goes by its shape and size, and **never by its kind**, or it would give the game away.

## Sharpness

The picture is drawn with as many pixels as the screen has, up to 4.8 million of them. That is nearly
all of an unfolded iPhone Duo. If the frame rate is under 50 for two seconds, `src/view/sharpness.ts` tries
fewer, and **puts them back if that did not help,** because a phone in low power mode runs at 30 whatever
it is asked to draw. When things pick up it tries more again. The Performance readout says what it is at.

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
| `src/sim/sight.ts` | What the furniture gets in the way of. |
| `src/game.ts` | Claims, money, repairs, goals, prices, saves and save codes. |
| `src/sim/jars.ts` | Where the jars are, and where each jawbreaker in one goes. |
| `src/sim/shelf.ts` | Where every piece on the shelves goes, and which slot a point belongs to. |
| `src/view/playback.ts` | Blends physics steps into smooth frames, a step and a half behind the worker. |
| `src/view/camera.ts` | The sorting view, the swing into it, and the automatic look down. |
| `src/view/decor.ts` | The posters, the murals, what is painted on the floor and ceiling, and Gary. |
| `src/view/tags.ts` | The price tags. |
| `src/view/fittings.ts` | What moves by itself: dying lamps, the disco floor, the hat. |
| `src/view/audio.ts`, `ambience.ts` | The noises, the mixer, and what the store sounds like by itself. |
| `src/view/radio.ts`, `songs.ts` | The radio, and what it knows. |
| `src/view/shadows.ts` | Flattens everything on to the floor a second time, in the dark. |
| `src/view/confetti.ts` | For a slot, a jar or a rack that is done. |
| `src/view/atlas.ts` | Puts all of those, and the signs on the racks, on one texture and in one draw call. |
| `src/view/sharpness.ts` | How many pixels to draw. |
| `src/view/shelf.ts` | Draws the furniture, the labels, the homing arrow and the piece on the end of your finger. |
| `src/view/jars.ts` | Draws the glass, the lids, the labels and the bowl. |
| `src/view/wrappers.ts`, `emblem.ts` | What is printed on every variety, and the picture for each kind on the racks. |
| `src/view/scene.ts` | Drawing. One InstancedMesh per kind, with every wrapper of it in one layered texture. |
| `src/view/controls.ts` | Floating joystick, drag to look, WASD and mouse. |
| `src/view/pick.ts` | Works out which item a tap meant. |
| `src/engine.ts` | Ties those together. The benchmark and the soak. |
| `src/Store.tsx` | The game's screens: the goal, the register, the list of goals, the menu. |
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
- **A shelf has its own directions,** x along it and z out of its front, and they face all four ways. `toWorld()` and `toLocal()` are the only way across.
- **A piece being dragged is a stand-in** drawn by the page. The real one is with the worker, and
  the stand-in only goes once the real one has turned up in the same place.
- **The candy does not know about walls.** Anything that reaches for it, or puts it down, has to ask
  `sight.ts` what is in the way, or it works through a wall.
- **At a shelf the camera often stands inside the shelf across the aisle.** The near plane is what
  hides that, and a test holds every shelf to it.
- **Everything is in one draw call per kind,** and which wrapper a piece has is a number on the
  instance. A shader that draws a mesh again, like the nose, has to check that number itself.
- **A slot is claimed when a piece sets off, not when it lands,** by the page and the worker both.
  So the page counts pieces in the air (`ahead` in the engine) when it asks what still fits. If the two
  ever disagreed, a piece would hang in front of the shelf for ever.
- **All 322 labels are on one texture,** and only the changed one is sent to the graphics chip. The
  rack being sorted on to gets a second, sharper set laid over them.
- **Anything new on the floor is a fixture in `STORE`,** so it needs a new bake, and it must not stand
  where people sort. The tests check that every rack can still be walked up to.
- **A spill of marbles is one big touching group** if you are careless about what counts as touching. They get a real
  distance test (`closeGroups` in `world.ts`), and no ring of pinned ones round the player, or every step wakes all 400.
- **The bowl is the first jar.** Until it is full, that jar's numbers are the bowl's.
- **Leaving a shelf never turns the camera.** It used to, to face the mess, and people lost their bearings. The player walks
  backwards instead, since the camera would otherwise end up closer to the shelf than it was. Keep `leaveSeconds` slower than
  the feet, or it dips towards the shelf on the way.
- **The size of the screen is checked every frame,** not when the browser says that it has changed. iPhones say so too early when
  they are turned, and the picture ends up stretched.
- **Shadows are only on the floor,** and share the candy's own list of positions, so they cost draw calls but nothing per piece.
  Each spot is darkened once, by the stencil buffer. The menu can turn them off.
- **Posters never say what kind of candy a brand is.** That is the puzzle.
- **A repair draws the whole room again** (`dress` in `scene.ts`), because nearly all of it is one shape and one
  picture. That is a noticeable pause on a phone, and the white blink is there to cover it. Do not do it for anything that
  happens often.
- **Repairs only change how things look.** The furniture stays where it is, so the bakes and the saves still fit.
- **Lamps and floor tiles change slowly on purpose,** and hold still for anybody who has asked for less motion.
