import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COUNTS, LAYOUTS, LAYOUT_NAMES, SOAK, VIEW } from './config.ts';
import { Play } from './Play.tsx';
import { Engine, budget, isPhone, walkSeconds } from './engine.ts';
import { Menu, Store } from './Store.tsx';
import { copyText } from './copy.ts';
import { COLUMNS, asMarkdown, inOrder, type Measured, type Row } from './results.ts';
import type { Stick } from './view/controls.ts';

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    // Module workers, WebGL2 and SIMD are all needed. Anything older gets told so.
    try {
      const made = new Engine(canvas.current!);
      // For scripts that play the game in a browser. Not in anything that ships.
      if (import.meta.env.DEV) Object.assign(window, { engine: made });
      setEngine(made);
    } catch (error) {
      setBroken(error instanceof Error ? error.message : String(error));
    }
  }, []);
  return (
    <>
      <canvas ref={canvas} className="store" />
      {engine && <Hud engine={engine} />}
      {broken && <p className="broken">This browser cannot run the store: {broken}</p>}
    </>
  );
}

const items = (n: number) => n.toLocaleString('en-US');

function Hud({ engine }: { engine: Engine }) {
  const state = useSyncExternalStore(engine.subscribe, () => engine.state);
  const [open, setOpen] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [stats, setStats] = useState(false);
  const { job, load, readout: r } = state;
  const { playing } = engine;
  const walking = playing && state.docked === null && !state.intro && !state.goals && !state.finished && !state.shopping && !state.watching && !state.loading;

  // The table opens by itself when a run ends with something in it.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !job && (state.rows.length || state.soak.length)) setShowResults(true);
    wasRunning.current = !!job;
  }, [job, state.rows.length, state.soak.length]);

  const start = (run: () => void) => {
    setShowResults(false);
    run();
  };

  return (
    <div className="hud">
      {(!playing || stats) && <dl className="readout" aria-label="Performance">
        <Stat name="FPS" value={r.fps.toFixed(0)} bad={r.fps < budget.fps} />
        <Stat name="1% low" value={r.low.toFixed(0)} bad={r.low < budget.low} />
        <Stat name="Step" value={`${r.step.toFixed(1)} ms`} bad={r.step >= budget.step} />
        <Stat name="Bodies" value={items(r.bodies)} bad={r.bodies >= budget.bodies} />
        <Stat name="Awake" value={items(r.awake)} bad={r.awake >= budget.awake} />
        <Stat name="Draws" value={String(r.draws)} bad={r.draws >= budget.draws} />
        <Stat name="Speed" value={`${(r.speed * 100).toFixed(0)}%`} bad={r.speed < 0.95} />
        <Stat name="Res" value={`${r.resolution.toFixed(1)}x`} />
      </dl>}

      <Joystick engine={engine} />
      {!job && !state.loading && (playing ? <Store engine={engine} /> : <Play engine={engine} showPowers={!open} />)}

      {job ? (
        <div className="job" role="status">
          <span>{job.label}</span>
          <progress value={job.progress} max={1} />
          <button onClick={() => engine.cancel()}>Stop</button>
        </div>
      ) : playing ? !state.watching && <Menu engine={engine} stats={stats} setStats={setStats} /> : (
        <div className="corner">
          <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Test rig'}</button>
          {open && (
            <div className="panel">
              <fieldset disabled={state.loading}>
                <legend>Items</legend>
                <div className="row">
                  {COUNTS.map((count) => (
                    <button key={count} aria-pressed={load.count === count} onClick={() => engine.pick({ count })}>
                      {items(count)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset disabled={state.loading}>
                <legend>Layout</legend>
                <div className="row">
                  {LAYOUTS.map((layout) => (
                    <button key={layout} aria-pressed={load.layout === layout} onClick={() => engine.pick({ layout })}>
                      {LAYOUT_NAMES[layout]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="check">
                <input type="checkbox" checked={load.dormant} onChange={(e) => engine.setDormant(e.target.checked)} />
                Dormant zones
                <small>far items leave physics</small>
              </label>
              <div className="row">
                <label className="check">
                  <input type="checkbox" checked={state.cooldowns} onChange={(e) => engine.setCooldowns(e.target.checked)} />
                  Cooldowns
                </label>
                <label className="check">
                  <input type="checkbox" checked={state.sound} onChange={(e) => engine.setSound(e.target.checked)} />
                  Sound
                </label>
              </div>
              <div className="row">
                <button className="go" disabled={state.loading} onClick={() => start(() => engine.benchmark())}>
                  Run benchmark<small>about {Math.ceil(((walkSeconds() + 2) * COUNTS.length * LAYOUTS.length) / 60)} min</small>
                </button>
                <button className="go" disabled={state.loading} onClick={() => start(() => engine.soakTest())}>
                  Soak<small>{SOAK.minutes} min, this load</small>
                </button>
              </div>
              {(state.rows.length > 0 || state.soak.length > 0) && (
                <button onClick={() => setShowResults(true)}>Results</button>
              )}
              <button onClick={() => { setOpen(false); engine.backToStore(); }}>Back to the candy store</button>
            </div>
          )}
        </div>
      )}

      {job && state.mayDoze && <p className="hint">Tap the screen now and then, or the phone will go to sleep.</p>}
      {state.loading && !job && <p className="toast" role="status">{playing ? 'Opening the store…' : 'Wrecking the store…'}</p>}
      {state.notice && (
        <button className="toast notice" onClick={() => engine.dismissNotice()}>{state.notice}</button>
      )}
      {!isPhone && walking && (
        <p className="hint keys">Click to look around, Esc for the mouse. WASD walks. Click picks up. Walk into a shelf to sort. Q tips the basket out, G shows goals, E spends money at the register or a price tag{state.game.levels.magnet ? ', F is the magnet' : ''}{state.game.levels.reveal ? ', R is the X-ray' : ''}{state.game.levels.summon ? ', C is the summon' : ''}{state.game.levels.scoop ? ', V scoops' : ''}{state.game.levels.split ? ', X splits' : ''}.</p>
      )}
      {!isPhone && !playing && !job && !showResults && (
        <p className="hint keys">
          Click to look around, Esc for the mouse. WASD walks. Click grabs, right click puts down, Q tips the basket out.
          T targets what you are looking at. 1 to 4 are powers.
        </p>
      )}
      {(!playing || walking) && <p className="sideways">Turn the phone sideways. Hunting takes two thumbs.</p>}
      {showResults && !job && <Results engine={engine} onClose={() => setShowResults(false)} />}
    </div>
  );
}

function Stat({ name, value, bad = false }: { name: string; value: string; bad?: boolean }) {
  return (
    <div className={bad ? 'bad' : undefined}>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Drawn straight to the DOM. A thumb moves far too often to go through React. */
function Joystick({ engine }: { engine: Engine }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  useEffect(() => {
    engine.controls.onStick = (stick: Stick | null) => {
      const b = base.current;
      if (!b || !knob.current) return;
      b.hidden = !stick;
      if (!stick) return;
      b.style.transform = `translate(${stick.x}px, ${stick.y}px)`;
      knob.current.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
    };
    return () => {
      engine.controls.onStick = () => {};
    };
  }, [engine]);
  return (
    <div className="stick" ref={base} hidden style={{ '--r': `${VIEW.joystickRadius}px` } as React.CSSProperties}>
      <div ref={knob} />
    </div>
  );
}

function Cells({ row }: { row: Measured }) {
  return COLUMNS.map((c) => <td key={c.head} className={c.over?.(row, budget) ? 'bad' : undefined}>{c.show(row)}</td>);
}

function Results({ engine, onClose }: { engine: Engine; onClose: () => void }) {
  const { rows, soak, soakLoad } = engine.state;
  const [copied, setCopied] = useState('Copy');
  const soakTitle = soakLoad
    ? `${items(soakLoad.count)} items, ${LAYOUT_NAMES[soakLoad.layout].toLowerCase()}, dormant zones ${soakLoad.dormant ? 'on' : 'off'}`
    : '';
  const copy = async () => {
    const device =
      `${navigator.userAgent}\nGPU: ${engine.gpu}. Screen: ${window.innerWidth}x${window.innerHeight} at ${window.devicePixelRatio}x.`;
    setCopied((await copyText(asMarkdown(rows, soak, soakTitle, device))) ? 'Copied' : 'Copy failed');
    setTimeout(() => setCopied('Copy'), 1500);
  };
  const label = (r: Row) => `${r.layout}-${r.count}-${r.dormant}`;
  return (
    <section className="results" aria-label="Results">
      <header>
        <h1>Results</h1>
        <button className="go" onClick={copy}>{copied}</button>
        <button onClick={() => { engine.clearResults(); onClose(); }}>Clear</button>
        <button onClick={onClose}>Close</button>
      </header>
      <div className="scroll">
        {rows.length > 0 && (
          <table>
            <thead><tr><th>Zones</th><th>Layout</th><th>Items</th>{COLUMNS.map((c) => <th key={c.head}>{c.head}</th>)}</tr></thead>
            <tbody>
              {inOrder(rows).map((r) => (
                <tr key={label(r)}>
                  <td>{r.dormant ? 'on' : 'off'}</td>
                  <td>{r.layout === 'pile' ? 'Pile' : 'Heaps'}</td>
                  <td>{items(r.count)}{r.finished ? '' : ' (gave up)'}</td>
                  <Cells row={r} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {soak.length > 0 && (
          <>
            <h2>Soak: {soakTitle}</h2>
            <table>
              <thead><tr><th>Minute</th>{COLUMNS.map((c) => <th key={c.head}>{c.head}</th>)}</tr></thead>
              <tbody>{soak.map((r) => <tr key={r.minute}><td>{r.minute}</td><Cells row={r} /></tr>)}</tbody>
            </table>
          </>
        )}
        <p className="key">
          Red misses the {isPhone ? 'phone' : 'computer'} budget in docs/DESIGN.md. Speed under 100% means the physics could
          not keep up and the game ran slow. Res is the resolution it had dropped to by the end.
        </p>
      </div>
    </section>
  );
}
