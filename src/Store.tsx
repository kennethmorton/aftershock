// The game's screens over the store: progress, picking a section, the register, and the menu.
import { useState } from 'react';
import { COINS, SECTIONS, UPGRADES, type Upgrade } from './config.ts';
import type { Engine } from './engine.ts';
import { allDone, canBuy, isDone, priceOf, shelvedIn, stockIn, type Progress } from './game.ts';
import { slotsOf } from './sim/shelf.ts';
import { Basket, sectionName } from './Sort.tsx';
import { PowerButton } from './Play.tsx';
import { copyText } from './copy.ts';
import { picture } from './view/wrappers.ts';

const number = (n: number) => n.toLocaleString('en-US');

export function Store({ engine }: { engine: Engine }) {
  const { game, docked, choosing, finished, atRegister, shopping } = engine.state;
  const { section } = game;
  if (finished !== null) return <Finished engine={engine} section={finished} />;
  if (choosing) return <Choose engine={engine} />;
  const strays = engine.strays.length;
  const at = docked ?? section;
  return (
    <>
      {docked === null && <div className="crosshair" aria-hidden />}
      <div className="status">
        <button className="progress" onClick={engine.askSection}>
          <b>{sectionName(at)}</b> {at !== null && `${shelvedIn(game, at)} of ${stockIn(at)}`}
          {at !== null && <progress value={shelvedIn(game, at)} max={stockIn(at)} />}
        </button>
        <p className="coins"><b>{number(game.coins)}</b> coins</p>
      </div>
      {docked !== null && <button className="leave" onClick={() => engine.undock()}>Step back</button>}
      {docked === null && !shopping && (
        <div className="actions">
          {strays > 0 && <button onClick={engine.dropStrays}>Drop {strays} {strays === 1 ? 'stray' : 'strays'}</button>}
          {atRegister && <button className="go" onClick={() => engine.shop(true)}>Spend coins</button>}
          <PowerButton engine={engine} power="magnet" name="Magnet" hotkey="F" />
        </div>
      )}
      {shopping ? <Shop engine={engine} /> : <Basket engine={engine} />}
    </>
  );
}

function Cards({ engine }: { engine: Engine }) {
  const { game } = engine.state;
  return (
    <div className="cards">
      {SECTIONS.map(({ name, colour, kind }, section) => {
        const done = isDone(game, section);
        return (
          <button key={kind} disabled={done} aria-pressed={game.section === section} onClick={() => engine.chooseSection(section)}>
            <strong style={{ background: colour }}>{name}</strong>
            <span className="samples">{slotsOf(section).slice(0, 3).map((v) => <img key={v} src={picture(v)} alt="" />)}</span>
            <small>{done ? 'Done' : `${shelvedIn(game, section)} of ${stockIn(section)}`}</small>
            <progress value={shelvedIn(game, section)} max={stockIn(section)} />
          </button>
        );
      })}
    </div>
  );
}

function Choose({ engine }: { engine: Engine }) {
  const fresh = engine.state.game.section === null;
  return (
    <section className="sheet" aria-label="Pick a section">
      <h1>{fresh ? 'So, there was an earthquake' : 'Pick a section'}</h1>
      <p>
        {fresh
          ? 'Everything is on the floor. Pick a section, find its candy, and put it back on its shelf. Bars are the gentlest place to start.'
          : 'You can switch whenever you like. Nothing on a shelf is lost.'}
      </p>
      <Cards engine={engine} />
      {!fresh && <button onClick={engine.keepSection}>Back to the mess</button>}
    </section>
  );
}

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min ${Math.floor(seconds % 60)} s`;
};

function Finished({ engine, section }: { engine: Engine; section: number }) {
  const { game } = engine.state;
  const all = allDone(game);
  return (
    <section className="sheet" aria-label="Section finished">
      <h1>{all ? 'The store is back in order' : `The ${sectionName(section).toLowerCase()} are done`.replace('gum are', 'gum is')}</h1>
      <p>
        {all
          ? `Every last piece, in ${clock(game.seconds)}, with ${number(game.wrong)} tried in the wrong slot.`
          : `${stockIn(section)} pieces, and ${COINS.section} coins for finishing. ${clock(game.seconds)} so far. What next?`}
      </p>
      {all ? <button className="go" onClick={engine.startOver}>Wreck it again</button> : <Cards engine={engine} />}
      {all && <button onClick={engine.keepSection}>Admire it</button>}
    </section>
  );
}

function Shop({ engine }: { engine: Engine }) {
  const { game } = engine.state;
  return (
    <section className="shop" aria-label="Register">
      <header>
        <h2>Register</h2>
        <span><b>{number(game.coins)}</b> coins</span>
        <button onClick={() => engine.shop(false)}>Close</button>
      </header>
      {(Object.keys(UPGRADES) as Upgrade[]).map((u) => <Offer key={u} game={game} upgrade={u} onBuy={() => engine.buy(u)} />)}
    </section>
  );
}

function Offer({ game, upgrade, onBuy }: { game: Progress; upgrade: Upgrade; onBuy: () => void }) {
  const { name, what, unit, values } = UPGRADES[upgrade];
  const level = game.levels[upgrade];
  const price = priceOf(game, upgrade);
  const show = (n: number) => (n ? `${n} ${unit}` : 'off');
  return (
    <div className="offer">
      <div>
        <strong>{name}</strong> <small>{what}</small>
        <span>{price === null ? show(values[level]) : `${show(values[level])} to ${show(values[level + 1])}`}</span>
      </div>
      <button className="go" disabled={!canBuy(game, upgrade)} onClick={onBuy}>{price === null ? 'All bought' : `${price} coins`}</button>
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
