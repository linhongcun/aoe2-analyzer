/**
 * 沙盘竞技场 1v1 首层常显区：1A 隔墙建筑射程压制速判 + 1B 侦察摸墙窗口（issue 1989）。
 */
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import { formatMapTiles1 } from '../../../domain/mapMetricFormat';
import type { MapEnemyGoldPosition } from '../../../domain/mapModelTypes';
import {
  GOLDPOS_OPTIONS,
  type ArenaBadgeTone,
  type ArenaOverlayBuildingId,
  type ArenaRangeAnchor,
  type SandboxArenaStrategyModel,
} from '../../../domain/sandboxArenaStrategyTypes';
import { BuildingIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';

const fmt = (val: number | null | undefined, maxDecimals = 1) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals }));
const fmtTiles = (val: number | null | undefined) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
const fmtSigned = (val: number | null | undefined): string => {
  if (val == null || !Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 100) / 100;
  if (rounded > 0) return `+${rounded.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 格`;
  if (rounded === 0) return '0 格';
  return `${rounded.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 格`;
};

const TONE_CLS: Record<ArenaBadgeTone, string> = {
  good: 'is-good',
  warn: 'is-warn',
  bad: 'is-bad',
  neutral: 'is-neutral',
};

interface SandboxArenaRangeSectionProps {
  readonly strategy: SandboxArenaStrategyModel;
  readonly core: Core;
  readonly anchor: ArenaRangeAnchor;
  readonly goldpos: MapEnemyGoldPosition;
  readonly onSelectBuilding: (id: ArenaOverlayBuildingId) => void;
  readonly onSelectAnchor: (anchor: ArenaRangeAnchor) => void;
  readonly onSelectGoldpos: (goldpos: MapEnemyGoldPosition) => void;
  readonly onToggleRangeTech: (techId: number) => void;
}

export function SandboxArenaRangeSection({
  strategy,
  core,
  anchor,
  goldpos,
  onSelectBuilding,
  onSelectAnchor,
  onSelectGoldpos,
  onToggleRangeTech,
}: SandboxArenaRangeSectionProps) {
  const { calibration, backGoldDistribution, normalizedOverlay, overlayBuildingOptions, activeOverlayRange, rangeTargets, backGoldRef, tier } = strategy;
  const tierLabel = BUILD_MAP_TIER_LABELS[tier];
  const activeBuildingName = core.buildingById[normalizedOverlay.buildingId]?.zh ?? `建筑 ${normalizedOverlay.buildingId}`;

  const scoutId = strategy.scoutActive.scoutUnitId ?? 448;
  const scoutUnit = core.unitById[scoutId] ?? null;
  const scoutName = scoutUnit?.zh ?? '斥候骑兵';
  const scoutSpeed = strategy.scoutActive.travel.outbound.effectiveSpeed;
  const wallDist = strategy.scoutActive.travel.outbound.distance;
  const gateDist = strategy.scoutGateOnly.travel.outbound.distance;

  return (
    <>
      <section className="sbx-ms-block" aria-labelledby="sbx-arena-range-h" data-testid="arena-range-section">
        <header className="sbx-ms-block-head">
          <h3 id="sbx-arena-range-h">隔墙建筑射程压制速判</h3>
          <span className="sbx-ms-pill is-neutral nw">隔墙净距 · {tierLabel}档</span>
        </header>

        <div className="sbx-arena-range-grid">
          <div className="sbx-arena-range-controls">
            <div className="sbx-arena-ctl-group">
              <span className="sbx-ms-ctl-label">叠加建筑</span>
              <div className="sbx-arena-bldg-grid" role="radiogroup" aria-label="叠加建筑" onKeyDown={radioKeyboard}>
                {overlayBuildingOptions.map((opt) => {
                  const selected = normalizedOverlay.buildingId === opt.buildingId;
                  return (
                    <button
                      key={opt.buildingId}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={!opt.available}
                      className={`sbx-arena-bldg-btn${selected ? ' is-on' : ''}`}
                      data-testid={`arena-overlay-bldg-${opt.buildingId}`}
                      onClick={() => onSelectBuilding(opt.buildingId)}
                    >
                      {opt.building && <BuildingIcon b={opt.building} />}
                      <span className="sbx-arena-bldg-copy">
                        <strong>{opt.nameZh}</strong>
                        {!opt.available && opt.disabledReason && <span className="sbx-arena-bldg-dis">{opt.disabledReason}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sbx-arena-ctl-pair">
              <div className="sbx-arena-ctl-group">
                <span className="sbx-ms-ctl-label">放置锚点</span>
                <div className="sbx-ms-seg" role="radiogroup" aria-label="放置锚点" onKeyDown={radioKeyboard}>
                  {(
                    [
                      ['enemy_outside_wall', '敌墙外贴墙位'],
                      ['own_inside_defense', '我方防守位'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={anchor === val}
                      className={`sbx-ms-seg-btn${anchor === val ? ' is-on' : ''}`}
                      data-testid={`arena-anchor-${val}`}
                      onClick={() => onSelectAnchor(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sbx-arena-ctl-group">
                <span className="sbx-ms-ctl-label">敌主金方位</span>
                <div className="sbx-ms-seg" role="radiogroup" aria-label="敌主金方位" onKeyDown={radioKeyboard}>
                  {GOLDPOS_OPTIONS.map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={goldpos === val}
                      className={`sbx-ms-seg-btn${goldpos === val ? ' is-on' : ''}`}
                      data-testid={`arena-goldpos-${val}`}
                      onClick={() => onSelectGoldpos(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="sbx-arena-ctl-group">
              <span className="sbx-ms-ctl-label">生效射程科技</span>
              {normalizedOverlay.legalTechs.length === 0 ? (
                <p className="sbx-ms-muted">当前文明与时代下该建筑无额外射程科技。</p>
              ) : (
                <div className="sbx-arena-tech-row" role="group" aria-label="生效射程科技">
                  {normalizedOverlay.legalTechs.map((item) => {
                    const active = normalizedOverlay.techIds.includes(item.tech.id);
                    return (
                      <button
                        key={item.tech.id}
                        type="button"
                        aria-pressed={active}
                        className={`sbx-arena-tech-chip${active ? ' is-on' : ''}`}
                        data-testid={`arena-rtech-${item.tech.id}`}
                        onClick={() => onToggleRangeTech(item.tech.id)}
                      >
                        <TechIcon t={item.tech} />
                        <span>{item.tech.zh}</span>
                        {item.rangeDelta > 0 && <span className="num nw">+{item.rangeDelta}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="sbx-arena-range-summary" data-testid="arena-effective-range">
              <span>{activeBuildingName}生效射程</span>
              <strong className="num nw">{activeOverlayRange != null ? `${fmt(activeOverlayRange, 1)} 格` : '—'}</strong>
            </div>
          </div>

          <div className="sbx-arena-target-list" data-testid="arena-range-targets">
            {rangeTargets.map((row) => {
              const marginCur = row.result.marginByDistanceTier?.[tier] ?? null;
              const marginAll = row.result.marginTiles;
              const marginTone: ArenaBadgeTone =
                row.isEnemyMainGold && goldpos === 'unknown'
                  ? row.badge.tone
                  : row.result.status === 'covered'
                    ? 'good'
                    : row.result.status === 'seedDependent'
                      ? marginCur != null && marginCur >= 0
                        ? 'good'
                        : 'warn'
                      : row.result.status === 'outOfRange'
                        ? 'bad'
                        : 'neutral';
              return (
                <div key={row.id} className="sbx-arena-target-row" data-target-id={row.id}>
                  <div className="sbx-arena-target-top">
                    <strong>{row.label}</strong>
                    <span className={`sbx-ms-pill ${TONE_CLS[row.badge.tone]} nw`} data-badge-tone={row.badge.tone}>
                      {row.badge.text}
                    </span>
                  </div>

                  {row.result.status === 'unknown' ? (
                    <p className="sbx-ms-muted">{row.result.reason ?? '数据待补，暂不判定。'}</p>
                  ) : row.result.status === 'unavailable' ? (
                    <p className="sbx-ms-muted">{row.result.reason ?? '当前不可判定。'}</p>
                  ) : (
                    <div className="sbx-arena-target-metrics">
                      <span className={`sbx-arena-margin ${TONE_CLS[marginTone]} num nw`}>
                        {tierLabel}档格差 {fmtSigned(marginCur)}
                      </span>
                      {marginAll && (
                        <span className="sbx-ms-muted">
                          <span className="num nw">偏近 {fmtSigned(marginAll.max)}</span> /{' '}
                          <span className="num nw">典型 {fmtSigned(marginAll.typical)}</span> /{' '}
                          <span className="num nw">偏远 {fmtSigned(marginAll.min)}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {row.isEnemyMainGold && (goldpos === 'unknown' || goldpos === 'back') && (backGoldDistribution || backGoldRef?.sample) && (
                    <p className="sbx-arena-backgold-note" data-testid="arena-backgold-sample">
                      <Icon name="info" className="ic sbx-ms-mini-ic" />
                      {backGoldDistribution ? (
                        <span>
                          {goldpos === 'back' ? '已侦察背金，行军与石料账照常可用。' : '未侦察不默认前金。'}
                          <span className="num nw">{backGoldDistribution.sampleMatchCount} 局</span>{' '}
                          <span className="nw">DE {backGoldDistribution.dataBuild}</span> 非前向主金实测分位：最近石墙外缘中位{' '}
                          <strong className="num nw">{formatMapTiles1(backGoldDistribution.nearestWallExt.p50)} 格</strong>（
                          <span className="num nw">
                            P10–P90 {formatMapTiles1(backGoldDistribution.nearestWallExt.p10)}–{formatMapTiles1(backGoldDistribution.nearestWallExt.p90)} 格
                          </span>
                          ）
                          {backGoldDistribution.enemyGateWallExt && (
                            <>
                              、朝敌前门墙段外缘中位{' '}
                              <strong className="num nw">{formatMapTiles1(backGoldDistribution.enemyGateWallExt.p50)} 格</strong>（
                              <span className="num nw">
                                P10–P90 {formatMapTiles1(backGoldDistribution.enemyGateWallExt.p10)}–
                                {formatMapTiles1(backGoldDistribution.enemyGateWallExt.p90)} 格
                              </span>
                              ）
                            </>
                          )}
                          。
                        </span>
                      ) : (
                        backGoldRef?.sample && (
                          <span>
                            {goldpos === 'back' ? '已侦察背金，行军与石料账照常可用。' : '未侦察不默认前金。'}
                            对照样本（{backGoldRef.sample.version} 对局 <span className="num nw">{backGoldRef.sample.matchId}</span>{' '}
                            {backGoldRef.sample.playerLabelZh}）：最近侧墙隔墙{' '}
                            <strong className="num nw">{fmtTiles(backGoldRef.sample.nearestSideWallAcrossTiles)} 格</strong>、朝敌前门墙段隔墙{' '}
                            <strong className="num nw">{fmtTiles(backGoldRef.sample.enemyFacingGateWallAcrossTiles)} 格</strong>。
                          </span>
                        )
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="sbx-ms-block" aria-labelledby="sbx-arena-scout-h" data-testid="arena-scout-section">
        <header className="sbx-ms-block-head">
          <div className="sbx-ms-inline-title">
            {scoutUnit && <UnitIcon u={scoutUnit} />}
            <h3 id="sbx-arena-scout-h">侦察摸墙窗口（{scoutName}）</h3>
            <span className="sbx-ms-muted num nw">{fmt(scoutSpeed, 2)} 格/秒</span>
          </div>
          <span className="sbx-ms-pill is-neutral nw">
            {calibration.state === 'calibrated' ? (
              <>
                直线下界 · <span className="num nw">{calibration.sampleMatchCount} 局</span>排位分位
              </>
            ) : (
              '直线下界'
            )}
          </span>
        </header>

        <div className="sbx-arena-scout-grid">
          <div className="sbx-arena-scout-card">
            <span className="sbx-arena-scout-k sbx-ms-inline-arrow">
              己门
              <Icon name="arrow-right" className="ic sbx-ms-mini-ic" />
              最近敌墙/门（{tierLabel}档）
            </span>
            <strong className="num nw">{fmt(strategy.scoutActive.travel.gameSeconds?.[tier])} 秒</strong>
            <span className="sbx-ms-muted num nw">
              {wallDist.status === 'known' ? `${fmtTiles(wallDist.range[tier])} 格` : '—'} · 实时 {fmt(strategy.scoutActive.travel.realSeconds?.[tier])} 秒
            </span>
          </div>

          <div className="sbx-arena-scout-card">
            <span className="sbx-arena-scout-k">只算到最近敌门</span>
            <strong className="num nw">{fmt(strategy.scoutGateOnly.travel.gameSeconds?.[tier])} 秒</strong>
            <span className="sbx-ms-muted num nw">
              {gateDist.status === 'known' ? `${fmtTiles(gateDist.range[tier])} 格` : '—'} · 实时 {fmt(strategy.scoutGateOnly.travel.realSeconds?.[tier])} 秒
            </span>
          </div>

          <div className="sbx-arena-scout-card">
            <span className="sbx-arena-scout-k">黑暗开局移速参考</span>
            <strong className="num nw">{fmt(strategy.scoutDark.travel.gameSeconds?.[tier])} 秒</strong>
            <span className="sbx-ms-muted num nw">
              {fmt(strategy.scoutDark.travel.outbound.effectiveSpeed, 2)} 格/秒 · 实时 {fmt(strategy.scoutDark.travel.realSeconds?.[tier])} 秒
            </span>
          </div>
        </div>

        <footer className="sbx-ms-block-foot">
          <p className="sbx-ms-muted">
            {calibration.state === 'calibrated' ? (
              <>
                直线下界理论最快参考（<span className="num nw">{calibration.sampleMatchCount} 局</span>{' '}
                <span className="nw">DE {calibration.dataBuild}</span> 排位分位，不含障碍绕行；含绕门可通行实测步距见竞技场物理模型页）。
              </>
            ) : (
              '直线下界理论最快参考（不含绕行）；实战可走耗时待客户端多种子校准。'
            )}
          </p>
          <Link className="sbx-ms-btn nw" to={`/unit/${scoutId}`} data-testid="arena-scout-wiki-link">
            <Icon name="book-open" />
            <span>查看初始侦察百科</span>
          </Link>
        </footer>
      </section>
    </>
  );
}
