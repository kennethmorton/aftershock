// The basket, and sorting out of it by finger. Small baskets show every piece. Bigger ones stack them.
import { useEffect, useRef } from 'react';
import { SECTIONS } from './config.ts';
import { isPhone, type Engine } from './engine.ts';
import { STORE_COUNT, sectionOf, varietiesFor, varietyName } from './sim/items.ts';
import { picture } from './view/wrappers.ts';

const VARIETY = varietiesFor(STORE_COUNT, 'store');
/** The biggest basket that still shows its pieces one by one. */
const SINGLES = 5;
/** Stacks shown out on the floor. The number beside them says the rest. */
const PEEK = 8;
/** How far a finger moves before a press on a piece is a drag and not a tap. */
const SLIP = 7;
/** A finger covers what it holds, so the piece floats this far above it. */
const LIFT = 46;

interface Tile {
  key: number;
  variety: number;
  items: number[];
}

export function Basket({ engine }: { engine: Engine }) {
  const { cells, chosen, out, docked, game, hint } = engine.state;
  const tray = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const singles = cells.length <= SINGLES;
  const here = docked !== null;

  let tiles: (Tile | null)[];
  if (singles) tiles = cells.map((item, key) => (item === null ? null : { key, variety: VARIETY[item], items: [item] }));
  else {
    const stacks = new Map<number, Tile>();
    for (const item of cells) {
      if (item === null) continue;
      const variety = VARIETY[item];
      const stack = stacks.get(variety);
      if (stack) stack.items.push(item);
      else stacks.set(variety, { key: variety, variety, items: [item] });
    }
    tiles = [...stacks.values()];
    // At a shelf, only what goes on it, in the order of its slots.
    if (here) tiles = tiles.filter((t) => sectionOf(t!.variety) === docked).sort((a, b) => a!.variety - b!.variety);
  }
  const held = cells.filter((c) => c !== null).length;
  const elsewhere = here ? cells.filter((c) => c !== null && sectionOf(VARIETY[c]) !== docked).length : 0;

  useEffect(() => {
    engine.cellPlace = (item) => {
      const tile = tray.current?.querySelector(singles ? `[data-item="${item}"]` : `[data-variety="${VARIETY[item]}"]`) ?? tray.current;
      if (!tile) return [window.innerWidth / 2, window.innerHeight];
      const r = tile.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
  }, [engine, singles]);

  const shown = here || singles ? tiles : tiles.slice(0, PEEK);
  return (
    <>
      <div className={`basket${here ? ' docked' : ''}${singles ? '' : ' stacked'}`} ref={tray}>
        {shown.map((tile, index) => {
          if (!tile) return <span key={index} />;
          const { key, variety, items } = tile;
          const left = items.filter((i) => !out.includes(i));
          const item = left[0] ?? items[0];
          const wrongShelf = here && sectionOf(variety) !== docked;
          return (
            <button
              // Only hidden while it is out. iPhones lose track of a finger if what it pressed goes away.
              key={key} className={left.length ? (wrongShelf ? 'stray' : undefined) : 'out'} disabled={wrongShelf}
              data-item={items[0]} data-variety={variety} tabIndex={here ? 0 : -1}
              aria-pressed={chosen !== null && items.includes(chosen)}
              aria-label={`${varietyName(variety)}${items.length > 1 ? `, ${items.length}` : ''}`}
              onPointerDown={(e) => {
                if (!here || press.current || !left.length) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
                follow(engine, item, press, e.pointerType !== 'mouse');
              }}
              // Taps by finger and mouse are dealt with above. This is Enter and Space.
              onClick={(e) => e.detail === 0 && engine.choose(item)}
            >
              <img src={picture(variety)} alt="" draggable={false} />
              {left.length > 1 && <b>{left.length}</b>}
            </button>
          );
        })}
        {!here && !singles && <em>{held} of {cells.length}</em>}
      </div>
      {elsewhere > 0 && !singles && <p className="elsewhere">{elsewhere} more for other shelves</p>}
      {hint ? <p className="toast" role="status">{hint}</p>
        : here && game.shelf.reduce((a, b) => a + b, 0) < 10 && (
          <p className="toast">{chosen === null ? `Drag each one to its slot` : `${isPhone ? 'Tap' : 'Click'} its slot`}</p>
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

export const sectionName = (section: number | null) => (section === null ? 'Pick a section' : SECTIONS[section].name);
