import { Fragment } from 'react';
import type { UnitCoreDeltaPart, UnitCoreDeltaSource } from '../../../domain/unitCorePreview';

/** 核心属性差值来源短标（issue 1932）。 */
export const DELTA_SOURCE_LABEL: Record<UnitCoreDeltaSource, string> = {
  'age-auto': '通用升时代',
  civ: '文明被动',
  'own-team': '本方团队',
  tech: '科技',
};

export function CoreDeltaParts({ parts, inline = false }: { parts: readonly UnitCoreDeltaPart[]; inline?: boolean }) {
  if (parts.length === 0) return null;
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag className={inline ? 'ud-core-deltas is-inline' : 'ud-core-deltas'} data-t="unit-core-deltas">
      {parts.map((part, index) => (
        <Fragment key={part.source}>
          {index > 0 ? ' ' : null}
          <span className={`ud-core-delta is-src-${part.source} is-${part.tone} nw`} data-source={part.source} data-tone={part.tone}>
            <span className="ud-core-delta-src">{DELTA_SOURCE_LABEL[part.source]}</span> <span className="ud-core-delta-val num">{part.deltaText}</span>
          </span>
        </Fragment>
      ))}
    </Tag>
  );
}
