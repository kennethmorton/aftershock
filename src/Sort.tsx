// The basket, and sorting out of it by finger. It starts out as a jumble. Stacking what matches, and
// showing only what fits the shelf, have to be bought.
import { useEffect, useRef, useState } from 'react';
import { isPhone, type Engine } from './engine.ts';
import { placed, valueOf } from './game.ts';
import { STORE_COUNT, varietiesFor, varietyName } from './sim/items.ts';
import { picture } from './view/wrappers.ts';

const VARIETY = varietiesFor(STORE_COUNT, 'store');
/** Up to this many places, the basket shows the empty ones too. */
const SMALL = 5;
/** Tiles shown out on the floor, newest last. The number beside them says the rest. */
const PEEK = 7;
/** Tiles shown at a shelf before it takes a second page. */
const PAGE = 10;
/** How far a finger moves before a press on a piece is a drag and not a tap. */
const SLIP = 7;
/** A finger covers what it holds, so the piece floats this far above it. */
const LIFT = 46;

interface Tile {
  key: string;
  variety: number;
  items: number[];
}

/** Pieces of the same variety together, or each on its own. */
function tilesOf(items: number[], stack: boolean): Tile[] {
  if (!stack) return items.map((item) => ({ key: `i${item}`, variety: VARIETY[item], items: [item] }));
  const stacks = new Map<number, Tile>();
  for (const item of items) {
    const variety = VARIETY[item];
    const tile = stacks.get(variety);
    if (tile) tile.items.push(item);
    else stacks.set(variety, { key: `v${variety}`, variety, items: [item] });
  }
  return [...stacks.values()];
}

export function Basket({ engine }: { engine: Engine }) {
  const { cells, chosen, out, docked, game, hint } = engine.state;
  const tray = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const [turned, setTurned] = useState(0);
  const here = docked !== null;
  const tidy = valueOf(game, 'tidy');
  const small = cells.length <= SMALL;
  const held = cells.filter((c): c is number => c !== null);

  const all: (Tile | null)[] = small && tidy < 2
    ? cells.map((item) => (item === null ? null : tilesOf([item], false)[0]))
    : tilesOf(here ? engine.shownAt(docked) : held, tidy > 0);
  const pages = here ? Math.max(1, Math.ceil(all.length / PAGE)) : 1;
  const page = Math.min(turned, pages - 1);
  const shown = here ? all.slice(page * PAGE, (page + 1) * PAGE) : small ? all : all.slice(-PEEK);

  useEffect(() => setTurned(0), [docked]);
  useEffect(() => {
    engine.cellPlace = (item) => {
      const tile = [...(tray.current?.querySelectorAll<HTMLElement>('[data-items]') ?? [])]
        .find((t) => t.dataset.items!.split(' ').includes(String(item))) ?? tray.current;
      if (!tile) return [window.innerWidth / 2, window.innerHeight];
      const r = tile.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
  }, [engine]);

  return (
    <>
      <div className={`basket${here ? ' docked' : ''}${small ? '' : ' loose'}`} ref={tray}>
        {pages > 1 && <button className="turn" aria-label="Earlier pieces" disabled={!page} onClick={() => setTurned(page - 1)}>‹</button>}
        <div className="tiles">
          {shown.map((tile, index) => {
            if (!tile) return <span key={index} />;
            const { key, variety, items } = tile;
            const left = items.filter((i) => !out.includes(i));
            const item = left[0] ?? items[0];
            return (
              <button
                // Only hidden while it is out. iPhones lose track of a finger if what it pressed goes away.
                key={key} className={left.length ? undefined : 'out'} data-items={items.join(' ')}
                aria-pressed={chosen !== null && items.includes(chosen)}
                aria-label={`${varietyName(variety)}${items.length > 1 ? `, ${items.length}` : ''}`}
                onPointerDown={(e) => {
                  if (!here || press.current || !left.length) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
                  follow(engine, item, press, e.pointerType !== 'mouse');
                }}
                // At a shelf, taps by finger and mouse are dealt with above, and this is Enter and Space.
                onClick={(e) => (!here || e.detail === 0) && engine.choose(item)}
              >
                <img src={picture(variety)} alt="" draggable={false} />
                {left.length > 1 && <b>{left.length}</b>}
              </button>
            );
          })}
        </div>
        {pages > 1 && <button className="turn" aria-label="More pieces" disabled={page === pages - 1} onClick={() => setTurned(page + 1)}>›</button>}
        {!here && !small && <em>{held.length} of {cells.length}</em>}
      </div>
      {hint ? <p className="toast" role="status">{hint}</p>
        : here && placed(game) < 3 && (
          <p className="toast">{chosen === null || out.includes(chosen) ? 'Drag a piece to a slot. See if it takes.' : `${isPhone ? 'Tap' : 'Click'} a slot`}</p>
        )}
    </>
  );
}

interface Press {
  id: number;
  x: number;
  y: number;
  moved: boolean;
}

/** Follows one finger from a press on a piece to its release. */
function follow(engine: Engine, item: number, press: { current: Press | null }, finger: boolean) {
  const lift = finger ? LIFT : 0;
  const move = (e: PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLIP) return;
    p.moved = true;
    engine.drag(item, e.clientX, e.clientY - lift);
  };
  const end = (e: PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    press.current = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!p.moved) {
      if (e.type === 'pointerup') engine.choose(item);
    } else if (e.type === 'pointerup') engine.drop(item, e.clientX, e.clientY - lift);
    else engine.drop(item, -1, -1);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
