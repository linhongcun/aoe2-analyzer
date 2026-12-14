/** 8 格同类数值与比例网格（6 雷达轴 + 攻击力含伤害类型 + 射程含对建筑射程），整格可点开单轴样本弹层。 */
import type { Unit } from '../../../domain/types';
import type { UnitCorePreviewResult } from '../../../domain/unitCorePreview';
import type { PeerStatAxisKey } from '../../../domain/unitPeerRadar';
import type { PeerStatCellModel } from '../../../domain/unitPeerRadarView';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { RangeB, rangeB } from '../../../shared/ui/RangeB';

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

export interface UnitPeerStatGridProps {
  readonly u: Unit;
  readonly preview: UnitCorePreviewResult | null;
  readonly cells: readonly PeerStatCellModel[];
  readonly onInspectAxis: (key: PeerStatAxisKey, trigger: HTMLElement | null) => void;
}

function CellBody({
  cell,
  u,
  preview,
  interactive,
}: {
  cell: PeerStatCellModel;
  u: Unit;
  preview: UnitCorePreviewResult | null;
  interactive: boolean;
}) {
  const isDps = cell.key === 'dps';
  const isRng = cell.key === 'rng';
  const isAtk = cell.key === 'atk';
  const rangeLike = preview ? { rng: preview.grid.rng.value, rngB: preview.rngB ?? undefined } : u;
  const showRangeBuilding = isRng && rangeB(rangeLike) !== null;
  const iconName: IconName = isAtk && cell.damageTypeLabel === '穿刺' ? 'bow-arrow' : AXIS_ICON[cell.key];
  const labelText =
    u.id === 331 && (cell.key === 'atk' || cell.key === 'rng')
      ? `${cell.label}（展开态）`
      : u.id === 331 && (cell.key === 'ma' || cell.key === 'pa' || cell.key === 'spd')
        ? `${cell.label}（打包态）`
        : cell.label;

  const fillPct = cell.currentRatio !== null ? Math.round(cell.currentRatio * 1000) / 10 : null;
  const meanPct = cell.meanRatio !== null ? Math.round(cell.meanRatio * 1000) / 10 : null;

  return (
    <>
      <span className="ud-peer-cell-top">
        <span className="ud-peer-cell-lab">
          <Icon name={iconName} />
          <span>{labelText}</span>
        </span>
        {cell.damageTypeLabel && <span className="ud-peer-tag is-dmg">{cell.damageTypeLabel}</span>}
        {cell.exceedsPeak && <span className="ud-peer-tag is-warn">超出上限</span>}
        {!cell.exceedsPeak && cell.thresholdFlag === 'high' && <span className="ud-peer-tag is-high">高于同类</span>}
        {!cell.exceedsPeak && cell.thresholdFlag === 'low' && <span className="ud-peer-tag is-low">低于同类</span>}
      </span>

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

      {showRangeBuilding && (
        <span className="ud-peer-extra">
          <RangeB u={rangeLike} />
        </span>
      )}

      {cell.refStatus === 'ready' && meanPct !== null && (
        <span className="ud-peer-bar-track" aria-hidden="true">
          <span
            className={`ud-peer-bar-fill${cell.thresholdFlag === 'high' ? ' is-high' : cell.thresholdFlag === 'low' ? ' is-low' : ''}`}
            style={{ width: `${fillPct ?? 0}%` }}
          />
          <span className="ud-peer-bar-mean" style={{ left: `${meanPct}%` }} />
        </span>
      )}

      <span className="ud-peer-meta">
        {cell.refStatus === 'ready' && cell.meanText && cell.peakText && (
          <>
            <span className="ud-peer-ref-line">
              <span>
                上限 <span className="num nw">{cell.peakText}</span>
              </span>
              <span>
                均值 <span className="num nw">{cell.meanText}</span>
              </span>
            </span>
            {cell.diffFromMeanText && (
              <span className="ud-peer-diff-line">
                <span className="num nw">{cell.diffFromMeanText}</span>
                {cell.pctFromMeanText && (
                  <span
                    className={`ud-peer-pct num nw${cell.thresholdFlag === 'high' ? ' is-high' : cell.thresholdFlag === 'low' ? ' is-low' : ''}`}
                  >
                    {cell.pctFromMeanText}
                  </span>
                )}
              </span>
            )}
          </>
        )}

        {cell.refStatus === 'signed-only' && cell.meanText && cell.peakText && (
          <>
            <span className="ud-peer-ref-line">
              <span>
                上限 <span className="num nw">{cell.peakText}</span>
              </span>
              <span>
                均值 <span className="num nw">{cell.meanText}</span>
              </span>
            </span>
            {cell.diffFromMeanText && (
              <span className="ud-peer-diff-line">
                <span>
                  点差 <span className="num nw">{cell.diffFromMeanText}</span>
                </span>
              </span>
            )}
            <span className="ud-peer-note">含负值，仅看原值与点差</span>
          </>
        )}

        {cell.refStatus === 'all-zero' && (
          <span className="ud-peer-note">
            全零 · 不算比例（上限 <span className="num nw">0</span> / 均值 <span className="num nw">0</span>）
          </span>
        )}

        {cell.refStatus === 'insufficient-sample' && (
          <span className="ud-peer-note">
            有效单位不足 <span className="num nw">3 个</span>
          </span>
        )}

        {cell.refStatus === 'loading' && <span className="ud-peer-note">参照待恢复</span>}
        {cell.refStatus === 'error' && <span className="ud-peer-note">参照待恢复</span>}
      </span>

      {cell.selfDeltaText !== null && (
        <span className="ud-peer-self-line">
          较基础 <span className="num nw">{cell.selfDeltaText}</span>
        </span>
      )}

      {interactive && <span className="sr-only">，点击查看样本与来源</span>}
    </>
  );
}

export function UnitPeerStatGrid({ u, preview, cells, onInspectAxis }: UnitPeerStatGridProps) {
  return (
    <div className="ud-peer-grid" data-t="unit-peer-stat-grid">
      {cells.map((cell) => {
        const isDps = cell.key === 'dps';
        const cls = `ud-stat ud-peer-cell${cell.inRadar ? ' is-radar-axis' : ' is-extra-axis'}${cell.canInspectSamples ? ' is-interactive' : ' is-static'}`;
        if (cell.canInspectSamples) {
          return (
            <button
              key={cell.key}
              type="button"
              className={cls}
              data-stat={cell.key}
              data-t={isDps ? 'unit-core-dps' : undefined}
              onClick={(event) => onInspectAxis(cell.key, event.currentTarget)}
            >
              <CellBody cell={cell} u={u} preview={preview} interactive />
            </button>
          );
        }
        return (
          <div key={cell.key} className={cls} data-stat={cell.key} data-t={isDps ? 'unit-core-dps' : undefined}>
            <CellBody cell={cell} u={u} preview={preview} interactive={false} />
          </div>
        );
      })}
    </div>
  );
}
