// The game's own screen: how far along the shelf is, the basket, and sorting out of it by finger.
import { useEffect, useRef, useState } from 'react';
import { BARS } from './config.ts';
import { isPhone, type Engine } from './engine.ts';
import { varietiesFor, varietyName } from './sim/items.ts';
import { picture } from './view/scene.ts';

const VARIETY = varietiesFor(BARS.count, 'bars');
/** How far a finger moves before a press on a bar is a drag and not a tap. */
const SLIP = 7;
/** A finger covers what it holds, so the bar floats this far above it. */
const LIFT = 46;

export function Sort({ engine }: { engine: Engine }) {
  const { cells, chosen, out, docked, shelf, hint, done } = engine.state;
  const placed = shelf.reduce((a, b) => a + b, 0);
  const tray = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  const middle = (index: number): [number, number] => {
    const r = tray.current!.children[index].getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  useEffect(() => {
    engine.cellPlace = (item) => middle(Math.max(0, engine.state.cells.indexOf(item)));
  }, [engine]);

  if (done) return <Done engine={engine} {...done} />;
  return (
    <>
      {!docked && <div className="crosshair" aria-hidden />}
      <div className="progress">
        <b>{placed}</b> of {BARS.count} bars
        <progress value={placed} max={BARS.count} />
      </div>

      <div className={docked ? 'basket docked' : 'basket'} ref={tray}>
        {cells.map((item, index) =>
          item === null ? <span key={index} /> : (
            <button
              // Only hidden while it is out. iPhones lose track of a finger if what it pressed goes away.
              key={index} className={out.includes(item) ? 'out' : undefined} tabIndex={docked ? 0 : -1} aria-pressed={chosen === item} aria-label={varietyName(VARIETY[item])}
              onPointerDown={(e) => {
                if (!docked || press.current || out.includes(item)) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
                follow(engine, item, press, middle(index), e.pointerType !== 'mouse');
              }}
              // Taps by finger and mouse are dealt with above. This is Enter and Space.
              onClick={(e) => e.detail === 0 && engine.choose(item, ...middle(index))}
            >
              <img src={picture(VARIETY[item])} alt="" draggable={false} />
            </button>
          ),
        )}
      </div>

      {docked && <button className="leave" onClick={() => engine.undock()}>Step back</button>}
      {hint ? <p className="toast" role="status">{hint}</p>
        : docked && placed < 10 && <p className="toast faint">{chosen === null ? 'Drag each bar to its slot' : `${isPhone ? 'Tap' : 'Click'} its slot`}</p>}
    </>
  );
}

/**
 * Follows one finger from a press on a bar to its release.
 */
function follow(
  engine: Engine, item: number, press: { current: { id: number; x: number; y: number; moved: boolean } | null },
  home: [number, number], finger: boolean,
) {
  const lift = finger ? LIFT : 0;
  const move = (e: PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLIP) return;
    p.moved = true;
    engine.drag(item, e.clientX, e.clientY - lift, home);
  };
  const end = (e: PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    press.current = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!p.moved) {
      if (e.type === 'pointerup') engine.choose(item, ...home);
    } else if (e.type === 'pointerup') engine.drop(item, e.clientX, e.clientY - lift);
    else engine.drop(item, ...home);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function Done({ engine, seconds, wrong }: { engine: Engine; seconds: number; wrong: number }) {
  const minutes = Math.floor(seconds / 60);
  return (
    <section className="done">
      <h1>The bars are back</h1>
      <p>
        {BARS.count} bars in {minutes}:{String(Math.floor(seconds % 60)).padStart(2, '0')}, or {(BARS.count / (seconds / 60)).toFixed(0)} a minute.{' '}
        {wrong ? `${wrong} went in the wrong slot first.` : 'None in the wrong slot.'}
      </p>
      <button className="go" onClick={engine.startGame}>Wreck it again</button>
    </section>
  );
}

/** The game's menu. Anything that throws the shelf away has to be pressed twice. */
export function Menu({ engine, stats, setStats }: { engine: Engine; stats: boolean; setStats: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const { sound, shelf } = engine.state;
  const started = shelf.some(Boolean);
  const leave = (go: () => void) => () => {
    setOpen(false);
    go();
  };
  return (
    <div className="corner">
      <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
      {open && (
        <div className="panel menu">
          <label className="check">
            <input type="checkbox" checked={sound} onChange={(e) => engine.setSound(e.target.checked)} />
            Sound
          </label>
          <label className="check">
            <input type="checkbox" checked={stats} onChange={(e) => setStats(e.target.checked)} />
            Show performance
          </label>
          <Sure ask={started} onClick={leave(engine.startGame)}>Start again</Sure>
          <Sure ask={started} onClick={leave(engine.startTest)}>Stress test and powers</Sure>
        </div>
      )}
    </div>
  );
}

function Sure({ ask, onClick, children }: { ask: boolean; onClick: () => void; children: string }) {
  const [asked, setAsked] = useState(false);
  return (
    <button className={asked ? 'go' : undefined} onClick={() => (ask && !asked ? setAsked(true) : onClick())}>
      {asked ? 'This empties the shelf. Sure?' : children}
    </button>
  );
}
