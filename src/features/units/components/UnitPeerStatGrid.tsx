/** 8 格同类数值与比例网格（6 雷达轴 + 攻击力含伤害类型 + 射程含对建筑射程），整格可点开单轴样本弹层。 */
import type { Unit } from '../../../domain/types';
import type { UnitCorePreviewResult } from '../../../domain/unitCorePreview';
import type { PeerStatAxisKey } from '../../../domain/unitPeerRadar';
import type { PeerStatCellModel, PeerPortraitViewModel } from '../../../domain/unitPeerRadarView';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { RangeB, rangeB } from '../../../shared/ui/RangeB';
import { UnitPeerConditionBox } from './UnitPeerRadarSvg';

const AXIS_ICON: Readonly<Record<PeerStatAxisKey, IconName>> = {
  dps: 'swords',
  hp: 'heart',
  ma: 'shield',
  pa: 'shield-half',
  spd: 'footprints',
  los: 'eye',
  atk: 'sword',
  rng: 'crosshair',
};

const isReferencePending = (cell: PeerStatCellModel) => cell.refStatus === 'loading' || cell.refStatus === 'error';
const showsSelfDelta = (cell: PeerStatCellModel) => cell.selfDeltaText !== null && !isReferencePending(cell);

export interface UnitPeerStatGridProps {
  readonly u: Unit;
  readonly preview: UnitCorePreviewResult | null;
  readonly view: PeerPortraitViewModel;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  readonly onInspectAxis: (key: PeerStatAxisKey, trigger: HTMLElement | null) => void;
}

function CellBody({
  cell,
  u,
  preview,
  interactive,
  isComparable,
}: {
  cell: PeerStatCellModel;
  u: Unit;
  preview: UnitCorePreviewResult | null;
  interactive: boolean;
  isComparable: boolean;
}) {
  const isDps = cell.key === 'dps';
  const rangeLike = preview ? { rng: preview.grid.rng.value, rngB: preview.rngB ?? undefined } : u;
  const iconName: IconName = cell.key === 'atk' && cell.damageTypeLabel === '穿刺' ? 'bow-arrow' : AXIS_ICON[cell.key];
  const labelSuffix =
    u.id === 331 && (cell.key === 'atk' || cell.key === 'rng')
      ? '（展开态）'
      : u.id === 331 && (cell.key === 'ma' || cell.key === 'pa' || cell.key === 'spd')
        ? '（打包态）'
        : null;
  const fillPct = cell.currentRatio !== null ? Math.round(cell.currentRatio * 1000) / 10 : null;
  const meanPct = cell.meanRatio !== null ? Math.round(cell.meanRatio * 1000) / 10 : null;
  const flagCls = isComparable && cell.thresholdFlag === 'high' ? ' is-high' : isComparable && cell.thresholdFlag === 'low' ? ' is-low' : '';
  const isNoTable = cell.refStatus === 'no-table';
  const hasBar = cell.refStatus === 'ready' && meanPct !== null;
  const hasStats = (cell.refStatus === 'ready' || cell.refStatus === 'signed-only') && cell.meanText && cell.peakText;
  const showDiffBlock = isComparable || cell.refStatus === 'signed-only';
  const thresholdText = !isComparable
    ? null
    : cell.exceedsPeak
      ? '超出上限'
      : cell.thresholdFlag === 'high'
        ? '高于同类'
        : cell.thresholdFlag === 'low'
          ? '低于同类'
          : null;
  const thresholdCls = !isComparable
    ? ''
    : cell.exceedsPeak
      ? ' is-warn'
      : cell.thresholdFlag === 'high'
        ? ' is-high'
        : cell.thresholdFlag === 'low'
          ? ' is-low'
          : '';

  return (
    <>
      <span className="ud-peer-cell-top">
        <span className="ud-peer-cell-lab">
          <Icon name={iconName} />
          <span className="ud-peer-label-copy">
            <span className="ud-peer-label-main">{cell.label}</span>
            {labelSuffix && <span className="ud-peer-label-suffix">{labelSuffix}</span>}
          </span>
        </span>
        {cell.damageTypeLabel && <span className="ud-peer-tag is-dmg">{cell.damageTypeLabel}</span>}
      </span>
      <span className="ud-peer-main">
        <span className={isDps ? 'ud-stat-val ud-dps-val' : 'ud-stat-val'}>
          {cell.currentValue !== null ? (
            <span className="ud-peer-val-pair nw">
              <span className="num nw">{cell.currentNumberText}</span>
              <span className="ud-stat-unit nw">{cell.unitLabel}</span>
            </span>
          ) : (
            <span className="ud-stat-reason" data-t={isDps ? 'dps-reason' : undefined}>
              {cell.currentNumberText}
            </span>
          )}
        </span>
        {cell.key === 'rng' && rangeB(rangeLike) !== null && (
          <span className="ud-peer-extra">
            <RangeB u={rangeLike} />
          </span>
        )}
      </span>
      {!isNoTable && (
        <span className={`ud-peer-bar-slot${hasBar ? '' : ' is-empty'}`} aria-hidden="true">
          {hasBar && (
            <span className="ud-peer-bar-track">
              <span className={`ud-peer-bar-fill${flagCls}`} style={{ width: `${fillPct ?? 0}%` }} />
              <span className="ud-peer-bar-mean" style={{ left: `${meanPct}%` }} />
            </span>
          )}
        </span>
      )}
      {!isNoTable && (
        <span className="ud-peer-meta">
          {hasStats ? (
            <>
              <span className="ud-peer-ref-line">
                <span>
                  上限 <span className="num nw">{cell.peakText}</span>
                </span>
                <span>
                  均值 <span className="num nw">{cell.meanText}</span>
                </span>
              </span>
              {showDiffBlock && (
                <span className="ud-peer-diff-block">
                  {isComparable && cell.diffFromMeanText && (
                    <span className="ud-peer-diff-line">
                      <span className="sr-only">较同类均值 </span>
                      {cell.refStatus === 'signed-only' ? (
                        <span>
                          点差 <span className="num nw">{cell.diffFromMeanText}</span>
                        </span>
                      ) : (
                        <>
                          <span className="num nw">{cell.diffFromMeanText}</span>
                          {cell.pctFromMeanText && <span className={`ud-peer-pct num nw${flagCls}`}>{cell.pctFromMeanText}</span>}
                        </>
                      )}
                    </span>
                  )}
                  {thresholdText && <span className={`ud-peer-threshold${thresholdCls}`}>{thresholdText}</span>}
                  {cell.refStatus === 'signed-only' && (
                    <span className="ud-peer-note">{isComparable ? '含负值，仅看原值与点差' : '含负值，不算比例'}</span>
                  )}
                </span>
              )}
            </>
          ) : (
            <span className="ud-peer-state-note">
              {cell.refStatus === 'all-zero' && (
                <>
                  全零 · 不算比例（上限 <span className="num nw">0</span> / 均值 <span className="num nw">0</span>）
                </>
              )}
              {cell.refStatus === 'insufficient-sample' && (
                <>
                  <span className="ud-peer-state-line">
                    <span className="num nw">{cell.subjectCount} 个</span>有效单位
                  </span>
                  <span className="ud-peer-state-line">
                    不足 <span className="num nw">3 个</span>，不作比较
                  </span>
                </>
              )}
              {isReferencePending(cell) && '参照待恢复'}
            </span>
          )}
        </span>
      )}
      {showsSelfDelta(cell) && (
        <span className="ud-peer-self-line">
          较基础 <span className="num nw">{cell.selfDeltaText}</span>
        </span>
      )}
      {interactive && <span className="sr-only">，点击查看样本与来源</span>}
    </>
  );
}

export function UnitPeerStatGrid({ u, preview, view, referenceState, onInspectAxis }: UnitPeerStatGridProps) {
  const showConditionBox = referenceState === 'ready';
  const conditionId = 'unit-peer-condition-summary';
  return (
    <div className="ud-peer-grid-col">
      {showConditionBox && <UnitPeerConditionBox id={conditionId} view={view} />}
      <div
        className="ud-peer-grid"
        data-t="unit-peer-stat-grid"
        role={showConditionBox ? 'group' : undefined}
        aria-label={showConditionBox ? '单位属性与同类参照' : undefined}
        aria-describedby={showConditionBox ? conditionId : undefined}
      >
        {view.cells.map((cell) => {
          const rowCount = cell.refStatus === 'no-table' ? (showsSelfDelta(cell) ? 3 : 2) : isReferencePending(cell) ? 5 : 6;
          const cls = `ud-stat ud-peer-cell${cell.inRadar ? ' is-radar-axis' : ' is-extra-axis'}${cell.canInspectSamples ? ' is-interactive' : ' is-static'} is-rows-${rowCount}${cell.refStatus === 'no-table' ? ' is-no-table' : ''}${isReferencePending(cell) ? ' is-reference-pending' : ''}`;
          const dt = cell.key === 'dps' ? 'unit-core-dps' : undefined;
          return cell.canInspectSamples ? (
            <button key={cell.key} type="button" className={cls} data-stat={cell.key} data-t={dt} onClick={(e) => onInspectAxis(cell.key, e.currentTarget)}>
              <CellBody cell={cell} u={u} preview={preview} interactive isComparable={view.isComparable} />
            </button>
          ) : (
            <div key={cell.key} className={cls} data-stat={cell.key} data-t={dt}>
              <CellBody cell={cell} u={u} preview={preview} interactive={false} isComparable={view.isComparable} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
