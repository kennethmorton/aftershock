# Aftershock Candy: game design doc

Dec 25, 2026 · @Kenneth Morton

## Summary

An earthquake has wrecked a candy store, and the player puts it back in order, one section at a time. It is a 3D browser game for phones and computers, with 3,000 to 5,000 physics objects. Upgrades and wand abilities turn a tedious job into a fast one.

**Fixed requirements**

- Web game that plays well on phones, built with Claude Code
- One large candy store after an earthquake, with real physics objects
- Sections for bars, taffy, gummies and gum, with their stock scattered across the whole store
- The player picks a section, walks around finding its items, then sorts them onto shelves by hand
- Upgrades for walking speed, carry capacity and automatic highlighting (radar)
- Wand-like abilities that locate and handle specific item types
- Small spheres sorted by color, which should be insane without abilities

Everything else here is a proposed default: names, counts, tuning numbers and technical choices. Change any of them that play badly. The working title is a placeholder.

## Core loop

Each section is a hunt followed by a sort, and the payout buys tools that make the next section faster.

1. **Pick a section.** Its empty shelves light up, and its item types become the current targets.
2. **Hunt.** Walk the store, dig through the mess and pick up matching items until the basket is full.
3. **Sort.** Return to the shelves and place each item in the slot for its variety. Items snap into neat rows.
4. **Get paid.** Each correct placement earns coins. Finishing a row, and then the section, pays a bonus.
5. **Upgrade.** Spend coins at the register, then keep going or switch sections.

The player can pick up items from other sections, but they take up basket space. There is no fail state and no timer.

### Controls

Design for touch first, then map the same actions to mouse and keyboard. Phones play in landscape.

| Action | Phone | Computer |
| --- | --- | --- |
| Walk | Left thumb, joystick appears where it lands | WASD |
| Look | Drag on the right half | Mouse |
| Grab | Tap an item | Click |
| Use an ability | Buttons by the right thumb | Number keys |
| Sort | Drag from the basket tray to a slot, or tap item then slot | Same, with the mouse |

- **Hunting is first person.** A tap picks the nearest target item within about 44 px, so thumbs do not need to be precise.
- **Sorting uses a docked view.** Walking up to a shelf locks the camera facing it and spreads the basket along the bottom of the screen. No walking or aiming while placing items.

* **The camera tilts down by itself** as the player nears a heap, and levels out as they walk away. Any look drag overrides it until they leave that heap.
* **No tap-to-walk.** The walking speed upgrade is the answer to long trips across the store, so price its first level as the cheapest purchase in the game.

## Store sections and items

The full store holds 3,800 items: 2,600 packaged pieces and 1,200 loose spheres.

| Section | Items | Varieties | Collider | What makes it different |
| --- | --- | --- | --- | --- |
| Bars | 600 | 10 | Box | Neat stacking by hand; the first section |
| Gum | 600 | 8 | Box | Small packs that hide under everything |
| Gummies | 600 | 8 | Box | Floppy-looking bags that bury other items |
| Taffy | 800 | 10 | Capsule | Similar wrappers, told apart by stripe color |
| Loose spheres | 1,200 | 2 candies × 5 colors | Sphere | Sorted into jars, not shelves |

**Shelf rules**

- Each shelf slot has a printed label and accepts one variety.
- A wrong item bounces back into the player’s hand with a sound. It costs nothing.
- Correct items snap to the next position in the row, facing forward.
- A full row plays a chime and locks.

**Pacing:** hand sorting at about 20 items a minute makes the bars section a 30-minute job. All 2,600 packaged items at that rate would take over two hours, so upgrades need to average about 60 a minute across the game. That brings the packaged stock to roughly 45 minutes.

All candy brands are invented. No real names, logos or wrapper designs.

## Upgrades and wand abilities

Upgrades are always on. Abilities are cast, and each has a cooldown.

| Upgrade | Start | Level 1 | Level 2 | Level 3 |
| --- | --- | --- | --- | --- |
| Walking speed (m/s) | 3 | 4 | 5 | 6 |
| Carry capacity (items) | 5 | 10 | 20 | 40 |
| Radar highlight radius (m) | Off | 4 | 8 | 16 |

Radar outlines target items near the player, but not items buried under others.

| Ability | What it does | Problem it solves | Cooldown |
| --- | --- | --- | --- |
| Reveal | Shows every item of one variety through the mess for 5 seconds | Finding the last few pieces | 20 s |
| Levitate | Lifts non-target items in a 2 m circle for 6 seconds | Buried items | 15 s |
| Summon | Pulls up to 20 visible target items into the basket | Repeated bending and grabbing | 25 s |
| Split | Separates a pile of spheres by color | Color sorting by hand | 30 s |

Hand placement stays the main way to fill shelves. No ability shelves items automatically, because hand sorting is the fun part.

Keep every number on this page in one config file so tuning never means hunting through code.

## Color-sorting the spheres

Two invented candies look nearly identical and share the same five colors. That makes 10 jars of 120 pieces each, spilled in three areas of 400.

- **By hand first.** The player fills one small bowl of 20 before Split can be bought. The misery is what makes Split worth buying.
- **Split sorts by color only.** It cannot tell the two candies apart, so each color pile still holds both.
- **Split level 2 also separates the candies.** This is the last and most expensive purchase.
- **Scoop.** Picks up 10 spheres at a time, whatever they are. Pouring a mixed scoop into a jar returns the wrong ones to the floor.

Each color also carries a small printed symbol, so the game works for colorblind players.

## Technical architecture

The limit is how many bodies are awake and touching at once, not how many exist. The design keeps nearly everything asleep or out of physics.

**Stack:** TypeScript, Vite, Three.js for rendering, and Rapier 3D (the SIMD WebAssembly build) for physics.

**Every item is in exactly one state**

| State | Physics body | Drawn as | Enters when |
| --- | --- | --- | --- |
| Dormant | None; saved position only | Instance | Its zone is far from the player |
| Asleep | Dynamic, sleeping | Instance | It has settled |
| Awake | Dynamic, simulated | Instance | It is bumped, dug out or dropped |
| Flying | None; scripted path | Instance | It is grabbed or summoned |
| Held | None | Basket model | It is in the basket |
| Shelved | None | Instance at its slot | It is placed correctly |

**Rules**

- **Rendering:** one InstancedMesh per variety, never one mesh per item.
- **Colliders:** boxes, capsules and spheres only. No mesh or convex-hull colliders on candy.
- **Physics in a Web Worker** at a fixed 60 Hz. The main thread interpolates between steps.
- **Send only awake transforms** from the worker, in transferable typed arrays. This avoids SharedArrayBuffer and the special hosting headers it needs.
- **Limit heap size to about 100 touching items.** Touching bodies form one group, and waking one can wake the whole group. Separate the heaps with gaps, shelves and fixtures.
- **Oversize the small candy** to about 3 cm across. Tiny bodies are unstable and hard to tap.
- **Bake the earthquake.** A Node script drops the items with a fixed seed, waits for them to settle and saves the positions. The game loads the store already wrecked.
- **Levitate and Split use scripted motion** and return items to physics at the end. Do not simulate them with forces.
- **Save progress** in IndexedDB: item states, coins and upgrades, written after each basket is shelved.

**Phone rules**

- **Same store on every device.** Phones keep more of it dormant and simulate only the zones near the player.
- **Cap the render resolution** at 1.5 times CSS pixels, and lower it automatically when the frame rate drops.
- **No real-time shadows.** Bake the store lighting and use a simple blob shadow under held items.
- **Save when the page is hidden,** not only after shelving. Phone players leave without warning.
- **Plan for lost saves.** Safari can clear a site’s stored data after about a week without a visit. Offer Add to Home Screen and a copyable save code.
- **Start audio on the first tap,** because phone browsers block it before then.

## Performance budget

The phone sets the budget. Measure on a real phone after 10 minutes of play, because phones slow down as they heat up.

| Measure | Phone | Computer |
| --- | --- | --- |
| Frame rate while walking through a heap | 60 FPS, never below 30 | 60 FPS, never below 45 |
| Physics step in the worker | Under 10 ms | Under 8 ms |
| Bodies in physics, awake or asleep | Under 1,000 | Under 5,000 |
| Awake bodies in normal play | Under 150 | Under 500 |
| Draw calls | Under 100 | Under 150 |
| Load time to a playable store | Under 8 s on cellular | Under 5 s |
| Download size | Under 15 MB | Under 15 MB |

**If 5,000 items miss the targets,** try these in order:

1. Shrink the heaps and put items to sleep sooner.
2. Make more of the store dormant.
3. Drop to 3,000 items.
4. Test a WebGPU physics engine such as [three-avbd](https://github.com/sbobyn/three-avbd/wiki) for the spheres only. It is young, so keep it behind an interface.

## Build order

Build the risky parts first. Do not start a milestone until the one before it passes.

1. **Stress test.** One room, mixed boxes, capsules and spheres, and a player who can plow through them. Runs on a real phone from the start, with touch controls. On-screen readout of FPS, step time, awake bodies and draw calls, with buttons for 1,000, 3,000, 5,000 and 8,000 items.
   - Done when the object budget is chosen from numbers measured on a real phone.
2. **Bars by hand.** One small room, 150 bars in 5 varieties, one shelf unit, a basket of 5, automatic camera tilt, the docked sorting view, snapping, and placement sounds. Gray-box art.
   - Done when sorting for 10 minutes on a phone is satisfying with no upgrades. If it is not, fix the feel or stop here.
3. **The whole store.** Baked earthquake, four packaged sections, section picking, coins, the three upgrades and saving.
   - Done when a section can be finished, paid out and reloaded from a save.
4. **Wand abilities.** Reveal, Levitate and Summon.
   - Done when each one clearly speeds up a different part of the job.
5. **Spheres.** Jars, scoop, the hand-sorted bowl and both levels of Split.
   - Done when the first Split feels like a rescue.
6. **Polish.** Final art, full audio, tuning and an ending when the store is clean.
   - Done when a new player finishes a section with no explanation.

## Out of scope and open questions

**Not in the first version:** multiplayer, accounts, a backend, customers, story, and aftershocks that knock shelves back down. Aftershocks are the strongest candidate for later, as an optional mode.

**Open questions**

- [ ] Which phone is the slowest one that has to run it well?
- [ ] Landscape or portrait? Landscape is assumed because hunting takes two thumbs. Try portrait for the docked sorting view in milestone 2.

## First prompt for Claude Code

Save this doc in the repo as `docs/DESIGN.md`, then paste:

```text
Read docs/DESIGN.md. Build milestone 1 only, the stress test. No gameplay.
Phones are a primary target, so it must run in mobile Safari and mobile Chrome.

- TypeScript, Vite, Three.js, and Rapier 3D (SIMD build) running in a Web Worker.
- Follow the rules under "Technical architecture", including the phone rules:
  instanced rendering, simple colliders, a fixed 60 Hz step, only awake transforms
  sent to the main thread, capped render resolution, no real-time shadows.
- One walled room. First-person player with a kinematic capsule that can push items.
- Touch: floating joystick on the left, drag to look on the right. Also WASD + mouse.
- Buttons to load 500, 1,000, 3,000, 5,000 and 8,000 mixed boxes, capsules and
  spheres.
- Two layouts: one giant pile, and separate heaps of about 100.
- A toggle for dormant zones: items far from the player leave physics but stay drawn.
- On-screen readout: FPS, 1% low FPS, physics step time, bodies in physics, awake
  bodies, draw calls.
- A "run benchmark" button that walks a fixed path through the items at every count
  and layout, then shows a results table with a copy button.
- A 10-minute soak mode that logs FPS once a minute, to catch heat throttling.

Check the current Rapier and Three.js docs for APIs before writing code.
When it runs, stop and tell me how to open it on my phone and run the benchmark.
Do not start milestone 2.
```
