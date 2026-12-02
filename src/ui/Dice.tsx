/** A pair of brass dayakattai — four-sided long dice with faces of 0 (blank), 1, 2 and 3 marks. */
import { useEffect, useState } from 'react';
import type { DiceState } from '../engine';

function Bar({ face, rolling, delay }: { face: number; rolling: boolean; delay: number }) {
  return (
    <div className={`kattai ${rolling ? 'rolling' : 'landed'}`} style={{ animationDelay: `${delay}ms` }} aria-hidden>
      <div className="kattai-face">
        {face === 0 ? <span className="kattai-blank" /> : Array.from({ length: face }, (_, i) => <span key={i} className="kattai-pip" />)}
      </div>
    </div>
  );
}

export function Dice({ dice, rollKey, speed, reduced }: { dice: DiceState | null; rollKey: number; speed: number; reduced: boolean }) {
  const [rolling, setRolling] = useState(false);
  const [shuffle, setShuffle] = useState<[number, number]>([1, 2]);
  useEffect(() => {
    if (!rollKey || reduced) return;
    setRolling(true);
    const iv = setInterval(() => setShuffle([Math.floor(Math.random() * 4), Math.floor(Math.random() * 4)]), 80);
    const t = setTimeout(() => {
      clearInterval(iv);
      setRolling(false);
    }, 650 / speed);
    return () => {
      clearInterval(iv);
      clearTimeout(t);
    };
  }, [rollKey]);
  const faces = rolling ? shuffle : dice?.faces ?? [1, 2];
  return (
    <div className="dice" aria-live="polite" aria-label={dice && !rolling ? `Threw ${dice.value}` : 'Dayakattai'}>
      <div className="dice-bars">
        <Bar face={faces[0]} rolling={rolling} delay={0} />
        <Bar face={faces[1]} rolling={rolling} delay={60} />
      </div>
      {dice && !rolling && (
        <div key={rollKey} className={`dice-value ${dice.bonus ? 'bonus' : ''}`}>
          {dice.value}
          {dice.value === 1 && <small>Thayam!</small>}
          {dice.value === 12 && <small>Panniru!</small>}
        </div>
      )}
    </div>
  );
}
