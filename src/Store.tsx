// The game's screens over the store: the goal, the money, the register, the list of goals and the menu.
import { useEffect, useState } from 'react';
import { GOALS, HAT, JARS, ORDER, REPAIRS, SECRET, SHELVES, UPGRADES, type Upgrade } from './config.ts';
import type { Engine, Lesson as Teach } from './engine.ts';
import { TRACKS, away, canBuy, canBuyHat, garyParts, isLocked, priceOf, rates, statOf, valueOf, type Progress } from './game.ts';
import { STORE_COUNT, varietyName } from './sim/items.ts';
import { picture } from './view/wrappers.ts';
import { Basket } from './Sort.tsx';
import { PowerButton } from './Play.tsx';
import { isPhone } from './engine.ts';
import { copyText } from './copy.ts';

const number = (n: number) => Math.floor(n).toLocaleString('en-US');

export function Store({ engine }: { engine: Engine }) {
  const { game, docked, intro, goals, finished, won, chosen, atRegister, shopping, atTag, watching, blinks } = engine.state;
  if (watching) return engine.state.hint ? <p className="toast low" role="status">{engine.state.hint}</p> : null;
  if (intro) return <Intro engine={engine} />;
  if (finished) return <Finished engine={engine} />;
  if (goals) return <Goals engine={engine} />;
  const next = ORDER.find((goal) => !SECRET.has(GOALS[goal][1]) && !game.paid.includes(goal)) ?? -1;
  const floor = docked === null;
  return (
    <>
      {blinks > 0 && <div className="blink" key={blinks} aria-hidden />}
      {floor && <div className="crosshair" aria-hidden />}
      {floor && !shopping && engine.state.lessons.filter((lesson) => !engine.state.hint || lesson === 'walk' || lesson === 'look').map((lesson) => <Lesson key={lesson} lesson={lesson} />)}
      <div className="status">
        <button className="progress" onClick={engine.showGoals}>
          {next < 0 ? <b>Every goal done</b> : <Goal game={game} goal={next} />}
        </button>
        <p className="money"><b>${number(game.money)}</b><Stars fixed={game.fixed.length} /></p>
        {floor && engine.state.cup.length > 0 && <Cup engine={engine} />}
      </div>
      {won.length > 0 && <p className="won" role="status" key={won[0]}>{GOALS[won[0]][0]} <b>${GOALS[won[0]][3]}</b></p>}
      {!floor && <button className="leave" onClick={() => engine.undock()}>Step back</button>}
      {floor && !shopping && (
        <div className="actions">
          {engine.held > 0 && <button onClick={engine.discard}>{chosen === null ? 'Tip out' : 'Drop it'}</button>}
          {atTag && (
            <button className="go" disabled={game.money < atTag.price} onClick={() => engine.fix(atTag.id)}>
              {atTag.does}, ${number(atTag.price)}
            </button>
          )}
          {atRegister && <button className="go" onClick={() => engine.shop(true)}>Spend money</button>}
          <div className="wands">
            {valueOf(game, 'reveal') > 0 && <PowerButton engine={engine} power="reveal" name="X-ray" hotkey="R" seeks />}
            {valueOf(game, 'summon') > 0 && <PowerButton engine={engine} power="summon" name="Summon" hotkey="C" seeks />}
            {valueOf(game, 'magnet') > 0 && <PowerButton engine={engine} power="magnet" name="Magnet" hotkey="F" />}
            {valueOf(game, 'split') > 0 && <PowerButton engine={engine} power="split" name="Split" hotkey="X" />}
            {valueOf(game, 'scoop') > 0 && (
              <button className="power" onClick={engine.scoop}><span>Scoop{!isPhone && <small>V</small>}</span></button>
            )}
          </div>
        </div>
      )}
      {shopping ? <Shop engine={engine} /> : <Basket engine={engine} />}
    </>
  );
}

/** What is in the cup, as it lies, which is in no order at all. Tapping it tips it out. */
function Cup({ engine }: { engine: Engine }) {
  const { cup } = engine.state;
  return (
    <button className="cup" onClick={engine.spill} aria-label={`Tip out the cup, ${cup.length} of ${engine.cupSize}`}>
      <span>{cup.map((item) => <img key={item} src={picture(engine.kindOfItem(item))} alt={varietyName(engine.kindOfItem(item))} />)}</span>
      <small>Cup, {cup.length} of {engine.cupSize}. Tap to tip out</small>
    </button>
  );
}

/** Five of them, each filled in by thirds. */
function Stars({ fixed }: { fixed: number }) {
  const row = (
    <svg viewBox="0 0 100 20" aria-hidden>
      {[0, 1, 2, 3, 4].map((n) => <path key={n} transform={`translate(${n * 20})`} d="M10 1l2.7 5.9 6.4.7-4.8 4.3 1.4 6.4L10 15l-5.7 3.3 1.4-6.4L.9 7.6l6.4-.7z" />)}
    </svg>
  );
  return (
    <span className="stars" role="img" aria-label={`${Math.floor(fixed / 3)} of 5 stars, ${fixed} of ${REPAIRS.length} repairs`}>
      {row}<i style={{ width: `${(fixed / REPAIRS.length) * 100}%` }}>{row}</i>
    </span>
  );
}

/** Shows somebody new what their hands are for. Each goes away as soon as they have done it. */
function Lesson({ lesson }: { lesson: Teach }) {
  switch (lesson) {
    case 'walk': return (
      <div className="lesson walk">
        {isPhone ? <i className="thumb" /> : <span className="caps"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>}
        <b>Walk</b>
      </div>
    );
    case 'look': return (
      <div className="lesson look">
        <i className="thumb" />
        <b>{isPhone ? 'Look' : 'Click to look'}</b>
      </div>
    );
    case 'grab': return <div className="lesson low"><b>{isPhone ? 'Tap' : 'Click'} some candy</b></div>;
    case 'rack': return <div className="lesson low"><b>Walk up to a rack</b></div>;
  }
}

/** What it is, how far along it is, and what it pays. */
function Goal({ game, goal }: { game: Progress; goal: number }) {
  const [text, stat, count, reward] = GOALS[goal];
  const done = game.paid.includes(goal);
  const at = done ? count : Math.min(count, statOf(game, stat));
  return (
    <>
      <span><b>{text}</b> <em>${reward}</em></span>
      {(done || count > 1) && <small>{done ? 'Done' : `${number(at)} of ${number(count)}`}</small>}
      {count > 1 && <progress value={at} max={count} />}
    </>
  );
}

function Goals({ engine }: { engine: Engine }) {
  const { game } = engine.state;
  const known = ORDER.filter((goal) => !SECRET.has(GOALS[goal][1]) || game.paid.includes(goal));
  const done = known.filter((goal) => game.paid.includes(goal));
  return (
    <section className="sheet" aria-label="Goals">
      <header>
        <h1>Goals</h1>
        <span>{number(away(game))} of {number(STORE_COUNT)} pieces put away</span>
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

/** Opened from the home screen, so there is no browser round it. Older iPhones only say so their own way. */
const housed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** On an iPhone, in a browser tab, on the game's own address. */
const homeless = /iPhone|iPad/.test(navigator.userAgent) && !housed && window.parent === window;
/** iPhones only do this for films. Everything else will do it for a game. */
const canFill = document.fullscreenEnabled === true && !housed;

function Intro({ engine }: { engine: Engine }) {
  return (
    <section className="sheet short" aria-label="Start">
      <h1>There has been an earthquake!</h1>
      <p>We need to clean this place up.</p>
      <button className="go" onClick={engine.carryOn}>Start picking up</button>
      {/* Now rather than later: the home screen has a save of its own, so moving means starting again. */}
      {homeless && !canFill && <p className="aside">To lose the tabs: Share, then Add to Home Screen.</p>}
    </section>
  );
}

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min ${Math.floor(seconds % 60)} s`;
};

function Finished({ engine }: { engine: Engine }) {
  const { seconds, tally, fixed, hat } = engine.state.game;
  const left = REPAIRS.length - fixed.length;
  return (
    <section className="sheet" aria-label="Finished">
      <h1>The store is back in order</h1>
      <p>
        {number(STORE_COUNT)} pieces on {SHELVES.length} racks and in {JARS.count} jars in {clock(seconds)}. You walked {number(tally.walked)} metres and
        were wrong {number(tally.wrong)} times.
      </p>
      <p>
        {left > 0 ? `${left} ${left === 1 ? 'thing is' : 'things are'} still broken. The insurance has finally paid, so you can afford the lot.`
          : hat ? 'Everything is fixed except the hat. Leave it. He likes it that way.' : 'Everything is fixed, and there is enough left for a hat.'}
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
        <p className="money"><b>${number(game.money)}</b><Stars fixed={game.fixed.length} /></p>
        <button onClick={() => engine.shop(false)}>Close</button>
      </header>
      <p>Pieces pay ${rates(game).piece} and full slots pay ${rates(game).slot}. Every repair raises that.</p>
      <div className="offers">
        {TRACKS.map((u) => <Offer key={u} game={game} upgrade={u} onBuy={() => engine.buy(u)} />)}
        <div className="offer">
          <div>
            <strong>Golden top hat</strong> <small>For Gary</small>
            <span>{game.hat ? 'He is wearing it' : garyParts(game) < 3 ? 'Does nothing. He needs a head first' : 'Does nothing'}</span>
          </div>
          <button className="go" disabled={!canBuyHat(game)} onClick={engine.buyHat}>{game.hat ? 'Got it' : `$${number(HAT.price)}`}</button>
        </div>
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
        <span>{isLocked(game, upgrade) ? 'Not until you have filled the bowl by hand' : price === null ? show(level) : `${show(level)} → ${show(level + 1)}`}</span>
        <i aria-label={`Level ${level} of ${prices.length}`}>{prices.map((_, n) => <u key={n} className={n < level ? 'on' : undefined} />)}</i>
      </div>
      <button className="go" disabled={!canBuy(game, upgrade)} onClick={onBuy}>{price === null ? 'Got it all' : `$${price}`}</button>
    </div>
  );
}

/** Anything that throws the game away has to be pressed twice. */
export function Menu({ engine, stats, setStats }: { engine: Engine; stats: boolean; setStats: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState('Copy a save code');
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  const { sound, music, shadows, unsaved, game } = engine.state;
  const [full, setFull] = useState(!!document.fullscreenElement);
  // There are other ways out of it than the menu.
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const fill = (on: boolean) => (on ? document.documentElement.requestFullscreen({ navigationUI: 'hide' }) : document.exitFullscreen()).catch(() => {});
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
            <label className="check">
              <input type="checkbox" checked={shadows} onChange={(e) => engine.setShadows(e.target.checked)} />
              Shadows
            </label>
            {canFill && (
              <label className="check">
                <input type="checkbox" checked={full} onChange={(e) => fill(e.target.checked)} />
                Full screen
              </label>
            )}
            {game.fixed.includes('radio') && (
              <label className="check">
                <input type="checkbox" checked={music} onChange={(e) => engine.setMusic(e.target.checked)} />
                Radio
              </label>
            )}
          </div>
          <p>{unsaved
            ? 'This browser will not keep your game. Copy a save code before you go.'
            : 'The game saves itself. A code moves it to another device, or brings it back if the browser forgets.'}
            {homeless && ' iPhones forget after a week unless the game is on the home screen. That starts a new game, so take a code.'}</p>
          <button onClick={copy}>{copied}</button>
          <div className="paste">
            <textarea value={code} rows={1} placeholder="Paste a code" aria-label="Save code" spellCheck={false}
              onChange={(e) => { setCode(e.target.value); setBad(false); }} />
            <button disabled={!code.trim()} onClick={() => (engine.openCode(code) ? close() : setBad(true))}>Load</button>
          </div>
          {bad && <p className="bad" role="alert">That is not a whole save code.</p>}
          {!isPhone && (
            <p className="keys">
              {[['WASD', 'walk'], ['Click', 'pick up'], ['Q', 'tip out'], ['E', 'spend'], ['G', 'goals'], ['Esc', 'free the mouse']]
                .map(([key, does]) => <span key={key}><kbd>{key}</kbd> {does}</span>)}
            </p>
          )}
          <button className={sure ? 'go' : undefined} onClick={() => { if (sure) { close(); engine.startOver(); } else setSure(true); }}>
            {sure ? 'This throws your game away. Sure?' : 'Start over'}
          </button>
          <button onClick={() => { close(); engine.startTest(); }}>Stress test and powers</button>
        </div>
      )}
    </div>
  );
}
