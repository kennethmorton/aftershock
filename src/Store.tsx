// The game's screens over the store: the goal, the money, the register, the list of goals and the menu.
import { useState } from 'react';
import { GOALS, SHELVES, SURPRISES, UPGRADES, type Upgrade } from './config.ts';
import type { Engine } from './engine.ts';
import { TRACKS, canBuy, placed, priceOf, statOf, valueOf, type Progress } from './game.ts';
import { STORE_COUNT } from './sim/items.ts';
import { Basket } from './Sort.tsx';
import { PowerButton } from './Play.tsx';
import { copyText } from './copy.ts';

const number = (n: number) => Math.floor(n).toLocaleString('en-US');

export function Store({ engine }: { engine: Engine }) {
  const { game, docked, intro, goals, finished, won, chosen, atRegister, shopping } = engine.state;
  if (intro) return <Intro engine={engine} />;
  if (finished) return <Finished engine={engine} />;
  if (goals) return <Goals engine={engine} />;
  const next = GOALS.findIndex((_, goal) => goal < SURPRISES && !game.paid.includes(goal));
  const floor = docked === null;
  return (
    <>
      {floor && <div className="crosshair" aria-hidden />}
      <div className="status">
        <button className="progress" onClick={engine.showGoals}>
          {next < 0 ? <b>Every goal done</b> : <Goal game={game} goal={next} />}
        </button>
        <p className="money"><b>${number(game.money)}</b></p>
      </div>
      {won.length > 0 && <p className="won" role="status" key={won[0]}>{GOALS[won[0]][0]} <b>${GOALS[won[0]][3]}</b></p>}
      {!floor && <button className="leave" onClick={() => engine.undock()}>Step back</button>}
      {floor && !shopping && (
        <div className="actions">
          {engine.held > 0 && <button onClick={engine.discard}>{chosen === null ? 'Tip out' : 'Drop it'}</button>}
          {atRegister && <button className="go" onClick={() => engine.shop(true)}>Spend money</button>}
          <div className="wands">
            {valueOf(game, 'reveal') > 0 && <PowerButton engine={engine} power="reveal" name="X-ray" hotkey="R" seeks />}
            {valueOf(game, 'summon') > 0 && <PowerButton engine={engine} power="summon" name="Summon" hotkey="C" seeks />}
            {valueOf(game, 'magnet') > 0 && <PowerButton engine={engine} power="magnet" name="Magnet" hotkey="F" />}
          </div>
        </div>
      )}
      {shopping ? <Shop engine={engine} /> : <Basket engine={engine} />}
    </>
  );
}

/** What it is, how far along it is, and what it pays. */
function Goal({ game, goal }: { game: Progress; goal: number }) {
  const [text, stat, count, reward] = GOALS[goal];
  const done = game.paid.includes(goal);
  const at = done ? count : Math.min(count, statOf(game, stat));
  return (
    <>
      <span><b>{text}</b> <em>${reward}</em></span>
      <small>{done ? 'Done' : `${number(at)} of ${number(count)}`}</small>
      <progress value={at} max={count} />
    </>
  );
}

function Goals({ engine }: { engine: Engine }) {
  const { game } = engine.state;
  const known = GOALS.map((_, goal) => goal).filter((goal) => goal < SURPRISES || game.paid.includes(goal));
  const done = known.filter((goal) => game.paid.includes(goal));
  return (
    <section className="sheet" aria-label="Goals">
      <header>
        <h1>Goals</h1>
        <span>{number(placed(game))} of {number(STORE_COUNT)} pieces put away</span>
        <button onClick={engine.carryOn}>Close</button>
      </header>
      <ul className="goals">
        {[...known.filter((goal) => !done.includes(goal)), ...done.reverse()].map((goal) => (
          <li key={goal} className={game.paid.includes(goal) ? 'done' : undefined}><Goal game={game} goal={goal} /></li>
        ))}
      </ul>
    </section>
  );
}

function Intro({ engine }: { engine: Engine }) {
  return (
    <section className="sheet" aria-label="Start">
      <h1>So, there was an earthquake</h1>
      <p>
        {number(STORE_COUNT)} pieces of candy are on the floor, and the racks are bare. Pick things up and take them to
        the rack for that kind of candy. Any empty slot on it will do. The first thing in a slot decides what the slot is for, and every brand fills a few.
      </p>
      <p>The wrappers do not say what is inside. Good luck.</p>
      <button className="go" onClick={engine.carryOn}>Start picking up</button>
    </section>
  );
}

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min ${Math.floor(seconds % 60)} s`;
};

function Finished({ engine }: { engine: Engine }) {
  const { seconds, tally } = engine.state.game;
  return (
    <section className="sheet" aria-label="Finished">
      <h1>The store is back in order</h1>
      <p>
        {number(STORE_COUNT)} pieces on {SHELVES.length} racks in {clock(seconds)}. You walked {number(tally.walked)} metres and
        were wrong {number(tally.wrong)} times.
      </p>
      <button className="go" onClick={engine.startOver}>Wreck it again</button>
      <button onClick={engine.carryOn}>Admire it</button>
    </section>
  );
}

function Shop({ engine }: { engine: Engine }) {
  const { game } = engine.state;
  return (
    <section className="sheet" aria-label="Register">
      <header>
        <h1>Register</h1>
        <p className="money"><b>${number(game.money)}</b></p>
        <button onClick={() => engine.shop(false)}>Close</button>
      </header>
      <div className="offers">
        {TRACKS.map((u) => <Offer key={u} game={game} upgrade={u} onBuy={() => engine.buy(u)} />)}
      </div>
    </section>
  );
}

function Offer({ game, upgrade, onBuy }: { game: Progress; upgrade: Upgrade; onBuy: () => void }) {
  const { name, what, unit, values, prices } = UPGRADES[upgrade];
  const level = game.levels[upgrade];
  const price = priceOf(game, upgrade);
  const show = (at: number) => (Array.isArray(unit) ? unit[at] : values[at] ? `${values[at]} ${unit}` : 'none');
  return (
    <div className="offer">
      <div>
        <strong>{name}</strong> <small>{what}</small>
        <span>{price === null ? show(level) : `${show(level)} → ${show(level + 1)}`}</span>
        <i aria-label={`Level ${level} of ${prices.length}`}>{prices.map((_, n) => <u key={n} className={n < level ? 'on' : undefined} />)}</i>
      </div>
      <button className="go" disabled={!canBuy(game, upgrade)} onClick={onBuy}>{price === null ? 'Got it all' : `$${price}`}</button>
    </div>
  );
}

/** On an iPhone, in a browser tab, on the game's own address. */
const homeless = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && window.parent === window;

/** Anything that throws the game away has to be pressed twice. */
export function Menu({ engine, stats, setStats }: { engine: Engine; stats: boolean; setStats: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState('Copy a save code');
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  const { sound, unsaved } = engine.state;
  const close = () => {
    setOpen(false);
    setSure(false);
    setBad(false);
    setCode('');
  };
  const copy = async () => {
    const text = engine.code;
    const ok = await copyText(text);
    // If the browser will not copy it, put it where it can be copied by hand.
    if (!ok) setCode(text);
    setCopied(ok ? 'Copied' : 'Copy it from the box');
    setTimeout(() => setCopied('Copy a save code'), 2500);
  };
  return (
    <div className="corner game">
      <button className="toggle" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>{open ? 'Close' : 'Menu'}</button>
      {open && (
        <div className="panel menu">
          <div className="row">
            <label className="check">
              <input type="checkbox" checked={sound} onChange={(e) => engine.setSound(e.target.checked)} />
              Sound
            </label>
            <label className="check">
              <input type="checkbox" checked={stats} onChange={(e) => setStats(e.target.checked)} />
              Performance
            </label>
          </div>
          <p>{unsaved
            ? 'This browser will not keep your game. Copy a save code before you go.'
            : 'The game saves itself. A code moves it to another device, or brings it back if the browser forgets.'}
            {homeless && ' iPhones forget after a week unless the game is on the home screen.'}</p>
          <button onClick={copy}>{copied}</button>
          <div className="paste">
            <textarea value={code} rows={1} placeholder="Paste a code" aria-label="Save code" spellCheck={false}
              onChange={(e) => { setCode(e.target.value); setBad(false); }} />
            <button disabled={!code.trim()} onClick={() => (engine.openCode(code) ? close() : setBad(true))}>Load</button>
          </div>
          {bad && <p className="bad" role="alert">That is not a whole save code.</p>}
          <button className={sure ? 'go' : undefined} onClick={() => { if (sure) { close(); engine.startOver(); } else setSure(true); }}>
            {sure ? 'This throws your game away. Sure?' : 'Start over'}
          </button>
          <button onClick={() => { close(); engine.startTest(); }}>Stress test and powers</button>
        </div>
      )}
    </div>
  );
}
