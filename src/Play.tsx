// What the player's hands touch: the crosshair, the basket, the target and the powers.
import { useState } from 'react';
import { POWERS, type Power } from './config.ts';
import { isPhone, targetName, type Engine } from './engine.ts';
import { KINDS, VARIETIES, varietyName } from './sim/items.ts';
import { picture } from './view/wrappers.ts';

const POWER_NAMES: [Power, string][] = [
  ['reveal', 'Reveal'], ['magnet', 'Magnet'], ['summon', 'Summon'], ['split', 'Split'],
];

/** Drains and counts down while it recharges. The readout redraws it a few times a second. */
export function PowerButton({ engine, power, name, hotkey, seeks }: {
  engine: Engine; power: Power; name: string; hotkey: string;
  /** Shows what it will go looking for. */
  seeks?: boolean;
}) {
  const left = Math.max(0, (engine.state.ready[power] - performance.now()) / 1000);
  return (
    <button className="power" disabled={left > 0} onClick={() => engine.power(power)}>
      <i style={{ height: `${(left / POWERS[power].cooldown) * 100}%` }} />
      {seeks && engine.wanted !== null && <img src={picture(engine.wanted)} alt={varietyName(engine.wanted)} />}
      <span>{name}{left > 0 ? <small>{Math.ceil(left)}</small> : !isPhone && <small>{hotkey}</small>}</span>
    </button>
  );
}

export function Play({ engine, showPowers }: { engine: Engine; showPowers: boolean }) {
  const { basket, inHand, target, hint } = engine.state;
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <div className="crosshair" aria-hidden />
      <button className="target" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
        {target !== null && <img src={picture(target)} alt="" />}
        <span><small>Target</small>{targetName(target)}</span>
      </button>

      {basket.length > 0 && (
        <div className="tray">
          <div className="stacks">
            {basket.map(({ variety, items }) => (
              <button
                key={variety} aria-pressed={inHand === variety} onClick={() => engine.hold(variety)}
                aria-label={`${varietyName(variety)}, ${items.length} held`}
              >
                <img src={picture(variety)} alt="" />
                {items.length > 1 && <b>{items.length}</b>}
              </button>
            ))}
          </div>
          <button className="tip" onClick={engine.tip}>Tip out<small>{engine.held} of {engine.room.capacity}</small></button>
        </div>
      )}

      {showPowers && (
        <div className="powers">
          {POWER_NAMES.map(([power, name], n) => <PowerButton key={power} engine={engine} power={power} name={name} hotkey={String(n + 1)} />)}
        </div>
      )}

      {hint ? <p className="toast" role="status">{hint}</p>
        : inHand !== null && <p className="toast">{isPhone ? 'Tap' : 'Click'} where it should go</p>}

      {choosing && (
        <section className="chooser" aria-label="Choose a target">
          {KINDS.map((kind) => (
            <div key={kind.id}>
              <h2>{kind.name}</h2>
              <div className="stacks">
                {VARIETIES.map((v, i) => v.kind.id === kind.id && (
                  <button
                    key={i} aria-pressed={target === i} aria-label={varietyName(i)}
                    onClick={() => { engine.setTarget(i); setChoosing(false); }}
                  >
                    <img src={picture(i)} alt="" />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
