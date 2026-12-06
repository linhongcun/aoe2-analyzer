/** 窄容器（< 720px）紧邻科技配置区上方的吸顶「实时变化摘要条」（宽双栏 display:none，issue 1941）。 */
import { formatHp } from '../../../domain/hpFormat';
import type { StatSet } from '../../../domain/types';
import {
  fmtTrim2,
  type UnitCoreDeltaPart,
  type UnitCoreGridStatKey,
  type UnitCorePreviewResult,
} from '../../../domain/unitCorePreview';
import type { UnitPortraitDpsView } from '../../../domain/unitPortrait';
import { Icon } from '../../../shared/ui/Icon';
import { DELTA_SOURCE_LABEL } from './unitCoreDeltaParts';

const AGE_SHORT: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };
const SUMMARY_ORDER: readonly [UnitCoreGridStatKey, string][] = [
  ['atk', '攻击'],
  ['hp', '生命'],
  ['ma', '近甲'],
  ['pa', '穿甲'],
  ['spd', '移速'],
  ['rng', '射程'],
  ['los', '视野'],
];

interface ChangedSummaryItem {
  key: string;
  label: string;
  baseText: string;
  valueText: string;
  parts: readonly UnitCoreDeltaPart[];
}

export interface UnitCoreLiveSummaryBarProps {
  readonly civZh: string | null;
  readonly activeAge: number | null;
  readonly selectedCount: number;
  readonly dps: UnitPortraitDpsView;
  readonly preview: UnitCorePreviewResult | null;
  readonly baseStats: StatSet;
  readonly onJumpRadar: () => void;
}

export function UnitCoreLiveSummaryBar({
  civZh,
  activeAge,
  selectedCount,
  dps,
  preview,
  baseStats,
  onJumpRadar,
}: UnitCoreLiveSummaryBarProps) {
  const changed: ChangedSummaryItem[] = [];
  if (preview) {
    for (const [key, label] of SUMMARY_ORDER) {
      const cell = preview.grid[key];
      if (!cell.delta) continue;
      changed.push({ key, label, baseText: cell.delta.baseText, valueText: cell.valueText, parts: cell.delta.parts });
      if (changed.length >= 4) break;
    }
    if (changed.length < 4 && preview.rof.applicable && preview.rof.delta) {
      const suffix = preview.rof.delta.baseText.endsWith(' 秒') ? ' 秒' : '秒';
      changed.push({
        key: 'rof',
        label: '间隔',
        baseText: preview.rof.delta.baseText,
        valueText: `${preview.rof.valueText}${suffix}`,
        parts: preview.rof.delta.parts,
      });
    }
  }

  const hasDiff = Boolean(preview && (dps.delta || changed.length > 0));
  const ageText = activeAge ? `${AGE_SHORT[activeAge] ?? activeAge}时代` : '';

  return (
    <div className="ud-live-summary" data-t="unit-core-live-summary" aria-label="实时变化摘要">
      <div className="ud-live-sum-head">
        <span className="ud-live-sum-ctx">
          {preview && civZh ? (
            <>
              <strong>{civZh}</strong>
              {' · '}
              <span>{ageText}</span>
              {' · '}
              <span className="num nw">{selectedCount} 项科技</span>
            </>
          ) : civZh ? (
            <>
              <strong>{civZh}</strong> · 目录基础
            </>
          ) : (
            '目录基础'
          )}
        </span>
        <button type="button" className="ud-live-sum-jump" data-t="unit-core-jump-radar" onClick={onJumpRadar}>
          <Icon name="arrow-up" />
          <span>看雷达</span>
        </button>
      </div>

      <div className="ud-live-sum-body">
        {dps.applicable ? (
          <span className="ud-live-sum-item is-dps" data-t="unit-core-sum-dps">
            <span className="ud-live-sum-lab">裸 DPS</span>
            {dps.delta ? (
              <>
                <span className="num nw ud-live-sum-base">{dps.baseText}</span>
                <Icon name="arrow-right" className="ic ud-delta-arrow" />
                <strong className="num nw">{dps.valueText}</strong>
                {dps.delta.parts.map((part) => (
                  <span key={part.source} className={`ud-core-delta is-src-${part.source} is-${part.tone} nw`}>
                    <span className="ud-core-delta-src">{DELTA_SOURCE_LABEL[part.source]}</span>{' '}
                    <span className="ud-core-delta-val num">{part.deltaText}</span>
                  </span>
                ))}
              </>
            ) : (
              <strong className="num nw">{dps.valueText}</strong>
            )}
          </span>
        ) : (
          <span className="ud-live-sum-item is-dps" data-t="unit-core-sum-dps">
            <span className="ud-live-sum-lab">生命</span>
            <strong className="num nw">{preview ? preview.grid.hp.valueText : formatHp(baseStats.hp)}</strong>
            {baseStats.rng > 0 && (
              <>
                <span className="ud-live-sum-sep">·</span>
                <span className="ud-live-sum-lab">射程</span>
                <strong className="num nw">{preview ? preview.grid.rng.valueText : fmtTrim2(baseStats.rng)}</strong>
              </>
            )}
            <span className="ud-live-sum-sep">·</span>
            <span className="ud-live-sum-lab">移速</span>
            <strong className="num nw">{preview ? preview.grid.spd.valueText : fmtTrim2(baseStats.spd)}</strong>
          </span>
        )}

        {hasDiff ? (
          changed.map((item) => (
            <span className="ud-live-sum-item" key={item.key} data-sum-stat={item.key}>
              <span className="ud-live-sum-lab">{item.label}</span>
              <span className="num nw ud-live-sum-base">{item.baseText}</span>
              <Icon name="arrow-right" className="ic ud-delta-arrow" />
              <strong className="num nw">{item.valueText}</strong>
              {item.parts.slice(0, 2).map((part) => (
                <span key={part.source} className={`ud-core-delta is-src-${part.source} is-${part.tone} nw`}>
                  <span className="ud-core-delta-src">{DELTA_SOURCE_LABEL[part.source]}</span>{' '}
                  <span className="ud-core-delta-val num">{part.deltaText}</span>
                </span>
              ))}
            </span>
          ))
        ) : (
          <span className="ud-live-sum-idle">当前与目录基础一致 · 点亮下方科技即时对照</span>
        )}
      </div>
    </div>
  );
}
