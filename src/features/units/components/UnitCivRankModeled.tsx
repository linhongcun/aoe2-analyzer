/**
 * Issue 1494：单位各文明满科技对照已建模专属机制行内标签与窄屏手风琴明细展示组件。
 */
import { Fragment } from 'react';
import { formatBdrSigned } from '../../../domain/damageCore';
import type { UnitCivRankRow } from '../../../domain/unitCivRank';
import { formatIgnoreArmorDetail, type ModeledTagSegment, type UnitCivRankModeledMech } from '../../../domain/unitCivRankModeled';
import { NumWrappedText } from '../../../shared/ui/widgets';

const NUM_TOKEN_RE = /([+×-]?\d+(?:\.\d+)?%?)/;

function renderNumTokens(text: string) {
  return text.split(NUM_TOKEN_RE).map((part, i) =>
    part && /\d/.test(part) ? (
      <span key={i} className="num">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function renderModeledSegments(segments: readonly ModeledTagSegment[]) {
  return segments.map((seg, i) => (
    <Fragment key={i}>
      <span className={seg.spaceAfter ? 'nw ucr-seg-sp' : 'nw'}>{renderNumTokens(seg.text)}</span>
      {seg.spaceAfter ? ' ' : null}
    </Fragment>
  ));
}

/** 桌面 ucr-bdr-tag title 与窄屏 .ucr-detail-mech 共用的同源额外伤害减免说明模板。 */
export function formatBdrDetail(rate: number): string {
  return `文明常驻：受到的额外伤害 ${formatBdrSigned(rate)}，已计入科技模拟器与单位 PK`;
}

export function CivRankIgnoreArmorTag({ techZh }: { techZh: string }) {
  const segments: ModeledTagSegment[] = [
    { text: '无视护甲 ·', spaceAfter: true },
    { text: techZh, spaceAfter: false },
    { text: '（已计入）', spaceAfter: false },
  ];
  return (
    <span className="ucr-tag is-modeled ds-inline-sm" data-t="ucr-modeled-tag" title={formatIgnoreArmorDetail(techZh)}>
      {renderModeledSegments(segments)}
    </span>
  );
}

export function CivRankModeledTag({ mech }: { mech: UnitCivRankModeledMech }) {
  return (
    <span className="ucr-tag is-modeled ds-inline-sm" data-t="ucr-modeled-tag" title={mech.detail}>
      {renderModeledSegments(mech.segments)}
    </span>
  );
}

export function UnitCivRankDetailMech({ row }: { row: UnitCivRankRow }) {
  const details: string[] = [];
  if (row.ignoreArmorTech) details.push(formatIgnoreArmorDetail(row.ignoreArmorTech));
  if (row.bonusDamageReduction !== undefined && row.bonusDamageReduction > 0) {
    details.push(formatBdrDetail(row.bonusDamageReduction));
  }
  for (const mech of row.modeledMechs ?? []) details.push(mech.detail);
  if (!details.length) return null;
  return (
    <div className="ucr-detail-mech ds-tone-good" data-t="ucr-detail-mech">
      <p className="ucr-detail-mech-title">已计入专属机制</p>
      <ul className="ucr-detail-mech-list">
        {details.map((text, idx) => (
          <li key={idx}>
            <NumWrappedText text={text} />
          </li>
        ))}
      </ul>
    </div>
  );
}
