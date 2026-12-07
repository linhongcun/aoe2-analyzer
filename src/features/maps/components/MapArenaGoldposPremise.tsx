/**
 * 卡 1「前置拍堡压墙」敌方主金朝向三态前提条、卡内三段切换与首指标视图（Issue 1908）。
 * 与 MapArenaTacticsCards 协同控制单文件行数，严格对齐 UX 表 B 逐字文案与 .num.nw 规则。
 */
import type { ArenaCastleDropCardModel } from '../../../domain/mapArenaTactics';
import type { DistanceTier, MapEnemyGoldPosition } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatNumber, formatSignedTiles } from '../mapWorkbenchFormat';
import { GOLDPOS_OPTIONS } from '../mapWorkbenchGoldpos';

const PREMISE_COPY: Readonly<Record<MapEnemyGoldPosition, string>> = {
  unknown: '敌方主金位置还没侦察。下面的射程结论只在前金时成立；背金时贴前墙压不到主金。',
  forward: '按已侦察前金推演：城堡贴主金前方最近的石墙外缘，瞄准最近金矿格边缘。',
  back: '按已侦察背金推演：前金压金模型不适用，本卡不给覆盖结论；行军施工与石料账照常可用。',
};

export function MapArenaGoldposPremise({
  goldpos,
  onChangeGoldpos,
}: {
  readonly goldpos: MapEnemyGoldPosition;
  readonly onChangeGoldpos: (next: MapEnemyGoldPosition) => void;
}) {
  return (
    <div className={`ds-subcard map-tactic-premise${goldpos === 'unknown' ? ' is-unknown' : ''}`} data-testid="map-castle-goldpos-premise">
      <Icon name={goldpos === 'unknown' ? 'triangle-alert' : 'info'} className="ic map-wb-inline-ic" />
      <p className="map-tactic-premise-text">{PREMISE_COPY[goldpos]}</p>
      <div className="map-wb-seg map-tactic-goldpos-seg" role="group" aria-label="在本卡切换敌方主金位置">
        {GOLDPOS_OPTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={goldpos === id ? 'on' : undefined}
            aria-pressed={goldpos === id}
            onClick={() => onChangeGoldpos(id)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CastleDropRangeMetric({
  castleDrop,
  seed,
  seedZh,
}: {
  readonly castleDrop: ArenaCastleDropCardModel;
  readonly seed: DistanceTier;
  readonly seedZh: string;
}) {
  const effRange = castleDrop.coverage.effectiveRange;
  const effRangeText = effRange !== null ? `${formatNumber(effRange, 1)} 格` : '—';
  const shotDist = castleDrop.coverage.effectiveShotDistance?.[seed] ?? null;
  const shotMargin = castleDrop.coverage.marginByDistanceTier?.[seed] ?? null;
  const backRef = castleDrop.backGoldRef;
  const wallThick = backRef?.wallThicknessTiles ?? 1;
  const nearAcross = backRef?.sample.nearestSideWallAcrossTiles ?? 18.46;
  const gateAcross = backRef?.sample.enemyFacingGateWallAcrossTiles ?? 28;

  if (castleDrop.goldpos === 'back') {
    return (
      <div className="map-tactic-metric ds-subcard ds-stack-md">
        <span className="map-tactic-k ds-muted-xs">有效射程 vs 背金录像样本</span>
        <strong className="map-tactic-v num nw">
          {effRangeText} / {nearAcross.toFixed(2)}–{gateAcross.toFixed(2)} 格
        </strong>
        <span className="map-tactic-sub ds-muted-xs">
          隔 <span className="num nw">{wallThick} 格</span>墙：最近侧墙 <span className="num nw">{nearAcross.toFixed(2)} 格</span>、朝敌前门墙段{' '}
          <span className="num nw">{gateAcross.toFixed(2)} 格</span>（<span className="num nw">1 局 1 家</span>，多局分布待校准）。
        </span>
      </div>
    );
  }

  if (castleDrop.goldpos === 'unknown') {
    return (
      <div className="map-tactic-metric ds-subcard ds-stack-md">
        <span className="map-tactic-k ds-muted-xs">有效射程 vs 敌主金（若为前金）</span>
        <strong className="map-tactic-v num nw">
          {effRangeText} / {shotDist !== null ? `${formatNumber(shotDist, 1)} 格` : '—'}
        </strong>
        <span className="map-tactic-sub ds-muted-xs">
          {shotMargin !== null ? (
            <>
              若为前金：格差 <span className="num nw">{formatSignedTiles(shotMargin)}</span>（{seedZh}档位跨墙）。若为背金：样本隔墙{' '}
              <span className="num nw">{nearAcross.toFixed(2)} 格</span>起，{effRange !== null && effRange >= nearAcross ? '须按实际位置核对。' : '够不到。'}
            </>
          ) : (
            (castleDrop.coverage.reason ?? '—')
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="map-tactic-metric ds-subcard ds-stack-md">
      <span className="map-tactic-k ds-muted-xs">有效射程 vs 敌墙内主金</span>
      <strong className="map-tactic-v num nw">
        {effRangeText} / {shotDist !== null ? `${formatNumber(shotDist, 1)} 格` : '—'}
      </strong>
      <span className="map-tactic-sub ds-muted-xs">
        {shotMargin !== null ? (
          <>
            格差 <span className="num nw">{formatSignedTiles(shotMargin)}</span>（{seedZh}档位跨墙）
          </>
        ) : (
          (castleDrop.coverage.reason ?? '—')
        )}
      </span>
    </div>
  );
}
