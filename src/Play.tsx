// What the player's hands touch: the crosshair, the basket, the target and the powers.
import { useState } from 'react';
import { HANDS, POWERS, type Power } from './config.ts';
import { isPhone, targetName, type Engine } from './engine.ts';
import { KINDS, VARIETIES, varietyName } from './sim/items.ts';
import { picture } from './view/scene.ts';

const POWER_NAMES: [Power, string][] = [
  ['reveal', 'Reveal'], ['levitate', 'Levitate'], ['summon', 'Summon'], ['split', 'Split'],
];

export function Play({ engine, showPowers }: { engine: Engine; showPowers: boolean }) {
  const { basket, inHand, target, ready, hint } = engine.state;
  const [choosing, setChoosing] = useState(false);
  // The readout redraws all of this a few times a second, which is often enough for a countdown.
  const now = performance.now();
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
          <button className="tip" onClick={engine.tip}>Tip out<small>{engine.held} of {HANDS.capacity}</small></button>
        </div>
      )}

      {showPowers && (
        <div className="powers">
          {POWER_NAMES.map(([power, name], n) => {
            const left = Math.max(0, (ready[power] - now) / 1000);
            return (
              <button key={power} disabled={left > 0} onClick={() => engine.power(power)}>
                <i style={{ height: `${(left / POWERS[power].cooldown) * 100}%` }} />
                <span>{name}{left > 0 ? <small>{Math.ceil(left)}</small> : !isPhone && <small>{n + 1}</small>}</span>
              </button>
            );
          })}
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
