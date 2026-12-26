/**
 * 黑森林 1v1 林道试算专属面板（issue 2629）：
 * 1) 「单人步行参照」（可走距离 / 直线下界 / 单人步行耗时 / 隘口与侧道统计；缺失或不通严禁报时）；
 * 2) 「资源站距 · 可走距离」（6 格可走站距与真实家池出现率、野猪与推鹿边界说明）。
 */
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import { extractMapGoldRelocateDistances, extractMapSiteDistances } from '../../../domain/buildMapEnv';
import {
  formatBfTierLabelZh,
  formatMapSampleSourceZh,
  formatRevealBreakdownZh,
  isValidHomePondRatio,
  resolveMapCalibrationSummary,
} from '../../../domain/mapCalibrationSummary';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { resolveSandboxWaterEvidence } from '../../../domain/sandboxMapCapability';
import { Icon } from '../../../shared/ui/Icon';

const fmt2 = (val: number | null | undefined) =>
  val == null || !Number.isFinite(val) ? '—' : Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/0+$/u, '').replace(/\.$/u, '');

const fmtSec2 = (val: number) => (Math.round(val * 100 + 1e-9) / 100).toFixed(2);

const fmtRatioZh = (r: { readonly count: number; readonly total: number; readonly ratio?: number } | null | undefined): string => {
  if (!isValidHomePondRatio(r)) return '未确认';
  const pct = (r.ratio !== undefined ? r.ratio * 100 : (r.count / r.total) * 100).toFixed(1);
  return `${pct}%（${r.count}/${r.total}）`;
};

export function BlackForestTrialPanel({
  model,
  choke,
  deerCount,
  civZh,
  tier = 'typical',
}: {
  readonly model: MapPhysicalModel;
  readonly choke: BlackForestChokeStatus;
  readonly deerCount: 0 | 1 | 2 | 3;
  readonly civZh: string;
  readonly tier?: DistanceTier;
}) {
  const cal = resolveMapCalibrationSummary(model);
  const effectiveTier: DistanceTier = cal.canUseMultiSeedTiers ? tier : 'typical';
  const tierLabelZh = formatBfTierLabelZh(effectiveTier, cal.canUseMultiSeedTiers);
  const sites = extractMapSiteDistances(model, effectiveTier);
  const goldReloc = extractMapGoldRelocateDistances(model, effectiveTier);
  const waterEvidence = resolveSandboxWaterEvidence(model);
  const cp = model.chokepointProfile;
  const sideRatioText = fmtRatioZh(cp?.extraChannelOccurrenceRatio);
  const pondRatioText = fmtRatioZh(cp?.homePondPresenceRatio);

  const siteCells = [
    { key: 'wood', label: '木材', tiles: sites?.wood ?? null },
    { key: 'berries', label: '浆果', tiles: sites?.berries ?? null },
    { key: 'gold', label: '主金', tiles: sites?.gold ?? null },
    { key: 'stone', label: '石料', tiles: sites?.stone ?? null },
    { key: 'boar', label: '野猪', tiles: sites?.boar ?? null },
    {
      key: 'relocate',
      label: '主金转副金',
      tiles: goldReloc?.mainGoldToSecondaryGoldTiles ?? null,
      sub: goldReloc?.secondaryGoldFromTcTiles != null ? `副金回城 ${fmt2(goldReloc.secondaryGoldFromTcTiles)} 格` : null,
    },
  ];

  const pondNote =
    waterEvidence.kind === 'assumed_available'
      ? '样本中有家池，试算假设水域可用。实际开局请先侦察。'
      : waterEvidence.kind === 'unverified_in_sample' && waterEvidence.observedCount === 0
        ? '样本中未观察到家池。'
        : '家池记录不完整，无法确认水域。';

  return (
    <div className="sbx-bf-panel" data-testid="bf-trial-panel">
      {/* 1. 单人步行参照（林道连通/缺失独立隔离） */}
      <section className="sbx-bf-card" aria-labelledby="sbx-bf-choke-title" data-testid="bf-choke-card">
        <div className="sbx-bf-card-head">
          <h4 id="sbx-bf-choke-title">
            <Icon name="footprints" />
            <span>单人步行参照</span>
          </h4>
          {choke.kind === 'ok' ? (
            <span className="bo-map-pill nw">
              通道 <span className="num nw">{choke.channelCount} 条</span> · 隘口 <span className="num nw">{choke.mainChokeWidthTiles} 格</span>
            </span>
          ) : (
            <span className="bo-map-pill is-warn nw" data-testid="bf-choke-no-time-badge">
              {choke.badgeZh}
            </span>
          )}
        </div>

        {choke.kind === 'ok' ? (
          <>
            <p className="sbx-bf-route-endpoints">
              {choke.fromZh} <Icon name="arrow-right" className="ic sbx-inline-ic" /> {choke.toZh}
            </p>
            <div className="sbx-bf-metrics-3">
              <div className="sbx-bf-metric" data-testid="bf-choke-walkable">
                <span className="sbx-bf-metric-label">林道可走</span>
                <strong className="num nw">{choke.walkableTiles.toFixed(2)} 格</strong>
              </div>
              <div className="sbx-bf-metric" data-testid="bf-choke-straight">
                <span className="sbx-bf-metric-label">直线下界</span>
                <strong className="num nw">{choke.straightLowerBoundTiles.toFixed(2)} 格</strong>
              </div>
              <div className="sbx-bf-metric is-accent" data-testid="bf-choke-walk-sec">
                <span className="sbx-bf-metric-label">单人步行</span>
                <strong className="num nw">约 {fmtSec2(choke.singleVillagerWalkSec)} 秒</strong>
              </div>
            </div>

            <div className="sbx-bf-corridor-viz" aria-hidden="true">
              <span className="sbx-bf-node">己方 TC</span>
              <span className="sbx-bf-lines">
                <span className="sbx-bf-line-walk" />
                <span className="sbx-bf-line-choke num nw">隘口 {choke.mainChokeWidthTiles} 格</span>
                <span className="sbx-bf-line-straight" />
              </span>
              <span className="sbx-bf-node">敌方 TC</span>
            </div>

            <p className="sbx-bf-note">
              按{civZh}黑暗村民移速 <span className="num nw">{choke.villagerSpeedTilesPerSec} 格/秒</span> 计，绕行约{' '}
              <span className="num nw">×{choke.detourRatio.toFixed(3)}</span>。{choke.assumptionZh}
            </p>
            <p className="sbx-bf-note">
              {formatMapSampleSourceZh(cal)} · {formatRevealBreakdownZh(cal)} · 侧道占比 <span className="num nw">{sideRatioText}</span> · 按前线对统计
            </p>
          </>
        ) : (
          <div className="sbx-bf-choke-blocked" data-testid="bf-choke-blocked">
            <strong>{choke.headlineZh}</strong>
            <p>{choke.detailZh}</p>
          </div>
        )}
      </section>

      {/* 2. 单家经济 · 资源站距（可走距离，单项缺失不阻塞独立核对） */}
      <section className="sbx-bf-card" aria-labelledby="sbx-bf-sites-title" data-testid="bf-sites-card">
        <div className="sbx-bf-card-head">
          <h4 id="sbx-bf-sites-title">
            <Icon name="tree-deciduous" />
            <span>资源站距 · 可走距离</span>
          </h4>
          <span className="bo-map-pill nw">{tierLabelZh}</span>
        </div>

        <dl className="sbx-bf-sites-grid">
          {siteCells.map((cell) => (
            <div key={cell.key} className="sbx-bf-site-cell" data-testid={`bf-site-${cell.key}`}>
              <dt>{cell.label}</dt>
              <dd className="num nw">{cell.tiles !== null ? `${fmt2(cell.tiles)} 格` : '未确认'}</dd>
              {cell.sub && <dd className="sbx-bf-site-sub num nw">{cell.sub}</dd>}
            </div>
          ))}
        </dl>

        <p className="sbx-bf-note">
          家池出现率 <span className="num nw">{pondRatioText}</span> · 按出生位统计。{pondNote} 计入常规 <span className="num nw">2 头</span>野猪，未计外圈猎物。
          {deerCount > 0 && (
            <>
              {' '}
              按手填 <span className="num nw">{deerCount} 只</span>鹿估算，未另计野鸡。
            </>
          )}
        </p>
      </section>
    </div>
  );
}

export default BlackForestTrialPanel;
