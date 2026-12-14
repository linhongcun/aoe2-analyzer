import type { CivBonusEnt } from '../../domain/civBonus';
import { Linked, NumWrappedText, SplitNumText } from './widgets';

export function BonusText({ b, linked = true }: { b: CivBonusEnt; linked?: boolean }) {
  const pattern =
    b.id === 'Bengalis-0'
      ? /(\d+\s*(?:个村民|人口|个模板))/g
      : b.civ === 'Sicilians'
        ? /([+−-]?\d+(?:\.\d+)?\s*%?)/g
        : b.civ === 'Tatars' && b.idx === 2
          ? /(\d+(?:\.\d+)?\s*头绵羊)/g
          : null;
  if (!pattern) return linked ? <Linked text={b.zh} wrapNums /> : <NumWrappedText text={b.zh} />;
  return <SplitNumText text={b.zh} pattern={pattern} renderPart={linked ? (part) => <Linked text={part} /> : undefined} />;
}
