/** 沙盘竞技场 1v1 次层 Tab 1（前置拍堡/拍塔）与 Tab 2（破墙拆门）。 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { ArenaBreachTacticRow } from '../../../domain/mapArenaTacticsTypes';
import type { MapEnemyGoldPosition, MapPhysicalModel } from '../../../domain/mapModelTypes';
import type { SandboxStrategyAge } from '../../../domain/sandboxArabiaStrategy';
import {
  ARENA_BUILDER_PRESETS,
  formatGoldposSyncLabel,
  getDropCoverageStatusPill,
  GOLDPOS_OPTIONS,
  type ArenaBadgeTone,
  type ArenaDropMode,
  type SandboxArenaStrategyModel,
} from '../../../domain/sandboxArenaStrategyTypes';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { ArenaAgeLockCard, ArenaBackGoldNote, ArenaRadioSeg, fmt, fmtCost, fmtInt, TONE_CLS } from './arenaStrategyUi';

const UNVERIFIED_META: Record<string, { text: string; tone: ArenaBadgeTone; note: string }> = {
  mangonel_unavailable: { text: '本文明不可训练', tone: 'neutral', note: '本文明科技树不可训练轻型投石车；东亚文明对应单位请看下方火箭推车。' },
  rocket_cart: { text: '规则未核实', tone: 'warn', note: '火箭推车对石墙/城门破口规则未核实，仅保留 .dat 单价、移速与单程行军，不输出攻城深链。' },
  petard: { text: '破口暂不推算', tone: 'neutral', note: '爆破兵一次性引爆与多体叠加规则未接入攻城计算器，仅保留 .dat 单价、移速与单程行军。' },
};
const unverifiedBadgeMeta = (row: ArenaBreachTacticRow) =>
  UNVERIFIED_META[row.rowKind] ?? { text: '规则未核实', tone: 'warn' as const, note: '轻型投石车破墙规则未核实，仅保留 .dat 单价、移速与单程行军，绝不伪造秒数。' };

export function SandboxArenaDropTab({
  strategy,
  dropMode,
  builders,
  goldpos,
  onDropModeChange,
  onBuildersChange,
  onSelectGoldpos,
  onSetAge,
}: {
  readonly strategy: SandboxArenaStrategyModel;
  readonly dropMode: ArenaDropMode;
  readonly builders: number;
  readonly goldpos: MapEnemyGoldPosition;
  readonly onDropModeChange: (mode: ArenaDropMode) => void;
  readonly onBuildersChange: (n: number) => void;
  readonly onSelectGoldpos: (goldpos: MapEnemyGoldPosition) => void;
  readonly onSetAge: (age: SandboxStrategyAge) => void;
}) {
  const [builderText, setBuilderText] = useState(String(builders));
  const [syncedBuilders, setSyncedBuilders] = useState(builders);
  if (builders !== syncedBuilders) {
    setSyncedBuilders(builders);
    setBuilderText(String(builders));
  }
  const parsed = /^\d+$/.test(builderText.trim()) ? Number(builderText.trim()) : null;
  const builderInvalid = parsed === null || parsed < 1 || parsed > 200;

  const { tier, isGeneric, tactics, towerDrop, backGoldRef, backGoldDistribution } = strategy;
  const tierLabel = BUILD_MAP_TIER_LABELS[tier];
  const isCastle = dropMode === 'castle';
  const castleLocked = isCastle && tactics.castleDrop.ageLocked;
  const activeLedger = isCastle ? tactics.castleDrop.forwardCastle : towerDrop.forwardTower;
  const activeCoverage = isCastle ? tactics.castleDrop.coverage : towerDrop.coverage;
  const activeStoneCap = isCastle ? tactics.castleDrop.insideStoneCap : towerDrop.insideStoneCap;
  const activeStoneShare = isCastle ? tactics.castleDrop.castleStoneShare : towerDrop.stoneShare;
  const activeHighlights = isCastle ? tactics.castleDrop.civHighlights : towerDrop.civHighlights;
  const activeLink = isCastle ? tactics.castleDrop.constructionLink : towerDrop.constructionLink;
  const activeBoundaries = isCastle ? tactics.castleDrop.boundaries : towerDrop.boundaries;
  const activeBuildingLabel = isCastle ? '城堡' : towerDrop.buildingName;
  const coveragePill = getDropCoverageStatusPill(castleLocked, goldpos, activeCoverage, tier);
  const travelDist = activeLedger?.travel?.outbound.distance;
  const travelDistTiles = travelDist?.status === 'known' ? travelDist.range[tier] : null;

  return (
    <div className="sbx-arena-tab-body" data-testid="arena-tab-castle">
      <div className="sbx-arena-drop-toolbar">
        <ArenaRadioSeg
          label="前置建筑模式"
          value={dropMode}
          options={[['castle', '前置拍堡（城堡）'], ['tower', `前置拍塔（${towerDrop.buildingName}）`]] as const}
          testIdPrefix="arena-drop-mode"
          onChange={onDropModeChange}
        />
        <div className="sbx-arena-builder-bar">
          <span className="sbx-ms-ctl-label">施工村民</span>
          <div className="sbx-arena-chip-row">
            {ARENA_BUILDER_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={builders === n && !builderInvalid}
                className={`sbx-arena-chip num nw${builders === n && !builderInvalid ? ' is-on' : ''}`}
                data-testid={`arena-builders-${n}`}
                onClick={() => {
                  setSyncedBuilders(n);
                  setBuilderText(String(n));
                  onBuildersChange(n);
                }}
              >
                {n} 农
              </button>
            ))}
            <label className="sbx-arena-custom-num">
              <span className="sr-only">自定义施工人数（1 至 200）</span>
              <input
                type="text"
                inputMode="numeric"
                className={`sbx-arena-num-input num${builderInvalid ? ' is-invalid' : ''}`}
                aria-label="自定义施工人数"
                aria-invalid={builderInvalid}
                aria-describedby={builderInvalid ? 'arena-builders-error' : undefined}
                value={builderText}
                data-testid="arena-builders-input"
                onChange={(e) => {
                  const raw = e.target.value;
                  setBuilderText(raw);
                  const trimmed = raw.trim();
                  if (/^\d+$/.test(trimmed)) {
                    const n = Number(trimmed);
                    if (n >= 1 && n <= 200) {
                      setSyncedBuilders(n);
                      onBuildersChange(n);
                    }
                  }
                }}
              />
              <span className="sbx-ms-muted nw">农</span>
            </label>
          </div>
        </div>
      </div>

      {builderInvalid && (
        <p id="arena-builders-error" className="sbx-ms-banner is-bad" role="status" data-testid="arena-builders-error">
          <Icon name="triangle-alert" />
          <span>施工人数须为 1 至 200 的整数；下方暂按上次有效值（{builders} 名村民）显示。</span>
        </p>
      )}

      {castleLocked ? (
        <ArenaAgeLockCard
          testId="arena-castle-feudal-lock"
          message="当前为封建时代，城堡尚未解锁，暂不推演前置拍堡与施工计算器复算（可切至城堡时代或上方改看前置拍塔）。"
          primaryIcon="castle"
          primaryLabel="切至城堡时代推演拍堡"
          primaryTestId="arena-jump-castle-btn"
          onPrimary={() => onSetAge(3)}
          extra={
            <button type="button" className="sbx-ms-btn" onClick={() => onDropModeChange('tower')}>
              <Icon name="tower-control" />
              <span>切至前置拍塔（{towerDrop.buildingName}）</span>
            </button>
          }
        />
      ) : (
        <>
          <div className="sbx-arena-premise-strip">
            <div className="sbx-arena-premise-left">
              <span className="sbx-ms-ctl-label">敌主金前提同步：{formatGoldposSyncLabel(goldpos)}</span>
              <span className={`sbx-ms-pill ${TONE_CLS[coveragePill.tone]} nw`} data-testid="arena-drop-coverage-pill">{coveragePill.text}</span>
            </div>
            <ArenaRadioSeg label="同步敌主金前提" value={goldpos} options={GOLDPOS_OPTIONS} onChange={onSelectGoldpos} />
          </div>

          <ArenaBackGoldNote goldpos={goldpos} backGoldDistribution={backGoldDistribution} backGoldRef={backGoldRef} />

          <div className="sbx-arena-ledger-grid" data-testid="arena-drop-ledger">
            <div className="sbx-arena-ledger-card">
              <span className="sbx-arena-ledger-k">行军段（理论最快 · {tierLabel}档）</span>
              <strong className="num nw">{fmt(activeLedger?.travelSeconds?.[tier])} 秒</strong>
              <span className="sbx-ms-muted">
                <span className="num nw">{travelDistTiles != null ? `${fmt(travelDistTiles, 1)} 格` : '—'}</span> · 村民 <span className="num nw">{fmt(activeLedger?.villagerSpeed, 2)} 格/秒</span>
              </span>
              {activeLedger?.travelSeconds && <span className="sbx-ms-muted num nw">区间 {fmt(activeLedger.travelSeconds.min)}–{fmt(activeLedger.travelSeconds.max)} 秒</span>}
            </div>

            <div className="sbx-arena-ledger-card">
              <span className="sbx-arena-ledger-k">到场施工段（{builders} 名村民 · .dat）</span>
              <strong className="num nw">{fmt(activeLedger?.buildSeconds)} 秒</strong>
              <span className="sbx-ms-muted num nw">{activeBuildingLabel}造价 {fmtCost(activeLedger?.effectiveBuildingCost)}</span>
              {activeLedger?.buildForgone != null && <span className="sbx-ms-muted num nw">施工期停采约 {fmt(activeLedger.buildForgone, 0)} 木</span>}
            </div>

            <div className="sbx-arena-ledger-card is-accent">
              <span className="sbx-arena-ledger-k">端到端合计与石料占主石</span>
              <strong className="num nw">{fmt(activeLedger?.totalSeconds?.[tier])} 秒</strong>
              <span className="sbx-ms-muted num nw">实时 {fmt(activeLedger?.totalRealSeconds?.[tier])} 秒</span>
              {activeStoneShare != null && activeStoneCap != null && (
                <span className="sbx-ms-muted">
                  占墙内名义主石（<span className="num nw">{fmtInt(activeStoneCap)} 石</span>）<span className="num nw">{fmt(activeStoneShare * 100, 1)}%</span>
                </span>
              )}
            </div>
          </div>

          {activeHighlights.length > 0 && (
            <ul className="sbx-arena-note-list" data-testid="arena-drop-highlights">
              {activeHighlights.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}

          <div className="sbx-arena-action-bar">
            {activeLink ? (
              <Link className="sbx-ms-btn is-primary nw" to={activeLink} data-testid="arena-construction-link">
                <Icon name="hammer" /><span>在施工计算器复算施工段</span><Icon name="arrow-right" />
              </Link>
            ) : isGeneric ? (
              <p className="sbx-ms-banner is-info" data-testid="arena-construction-generic-hint">
                <Icon name="info" /><span>当前为通用文明基线，施工计算器限定 56 个具名文明；在顶部选择具体文明后可携参前往施工计算器复算。</span>
              </p>
            ) : null}
          </div>

          <ul className="sbx-arena-boundaries">{activeBoundaries.map((b) => <li key={b}>{b}</li>)}</ul>
        </>
      )}
    </div>
  );
}

export function SandboxArenaBreachTab({
  strategy,
  model,
  core,
  onSetAge,
}: {
  readonly strategy: SandboxArenaStrategyModel;
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly onSetAge: (age: SandboxStrategyAge) => void;
}) {
  const { wallBreach } = strategy.tactics;
  const { tier } = strategy;
  const wsDist = model.distances.forwardWorkshopToEnemyWallTiles;

  return (
    <div className="sbx-arena-tab-body" data-testid="arena-tab-breach">
      <div className="sbx-arena-breach-meta">
        <span>
          对手（<strong>{strategy.oppCivZh}</strong>）石墙 <strong className="num nw">{fmtInt(wallBreach.wallHp)} HP</strong> · 城门 <strong className="num nw">{fmtInt(wallBreach.gateHp)} HP</strong>
        </span>
        <span className="sbx-ms-pill is-neutral">
          前线攻城厂距敌墙 <span className="num nw">{wsDist.status === 'known' ? `${fmt(wsDist.range[tier], 1)} 格` : '—'}</span>（情景估算）
        </span>
      </div>

      {wallBreach.defenderCaveats.length > 0 && (
        <div className="sbx-ms-banner is-warn" role="status" data-testid="arena-defender-caveats">
          <Icon name="shield" />
          <div>
            <strong>守方墙血加成警示（攻城计算器未自动叠加守方加成）</strong>
            <ul className="sbx-arena-caveat-ul">{wallBreach.defenderCaveats.map((item) => <li key={item.key}>{item.targetLabel}：{item.caveat.message}</li>)}</ul>
          </div>
        </div>
      )}

      {wallBreach.feudalLocked && (
        <ArenaAgeLockCard
          testId="arena-breach-feudal-lock"
          message={`当前为封建时代，${strategy.civZh}无常规攻城破墙单位；可切至城堡时代查看破墙拆门推演。`}
          primaryIcon="swords"
          primaryLabel="切至城堡时代查看破墙"
          onPrimary={() => onSetAge(3)}
        />
      )}

      {wallBreach.verifiedRows.length > 0 && (
        <div className="sbx-arena-breach-list" data-testid="arena-breach-verified">
          {wallBreach.verifiedRows.map((row) => {
            const unit = core.unitById[row.unitId];
            return (
              <article key={row.unitId} className="sbx-arena-breach-card" data-unit-id={row.unitId}>
                <div className="sbx-arena-breach-head">
                  <div className="sbx-ms-inline-title">
                    {unit && <UnitIcon u={unit} />}
                    <Link className="ulink" to={row.unitLink}><strong>{row.unitName}</strong></Link>
                    <span className="sbx-ms-pill is-neutral num nw">×{row.wall.count}</span>
                  </div>
                  <span className="sbx-ms-muted num nw">训练总价 {fmtCost(row.wall.totalTrainingCost)}</span>
                </div>
                <div className="sbx-arena-breach-nums">
                  <div>
                    <span className="sbx-ms-muted">行军 + 破石墙</span>
                    <strong className="num nw">{fmt(row.wall.totalSeconds?.[tier])} 秒</strong>
                    <span className="sbx-ms-muted num nw">破墙 {fmt(row.wall.breachSeconds)} 秒</span>
                  </div>
                  <div>
                    <span className="sbx-ms-muted">行军 + 拆城门</span>
                    <strong className="num nw">{fmt(row.gate?.totalSeconds?.[tier])} 秒</strong>
                    <span className="sbx-ms-muted num nw">拆门 {fmt(row.gate?.breachSeconds)} 秒</span>
                  </div>
                </div>
                <div className="sbx-arena-breach-links">
                  {row.wallSiegeLink && <Link className="sbx-ms-btn nw" to={row.wallSiegeLink} data-testid={`arena-siege-wall-${row.unitId}`}><Icon name="swords" /><span>攻城复算石墙</span></Link>}
                  {row.gateSiegeLink && <Link className="sbx-ms-btn nw" to={row.gateSiegeLink} data-testid={`arena-siege-gate-${row.unitId}`}><Icon name="swords" /><span>复算城门</span></Link>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {wallBreach.unverifiedRows.length > 0 && (
        <div className="sbx-arena-breach-list" data-testid="arena-breach-unverified">
          {wallBreach.unverifiedRows.map((row) => {
            const unit = core.unitById[row.unitId];
            const meta = unverifiedBadgeMeta(row);
            return (
              <article key={`${row.unitId}-${row.rowKind}`} className="sbx-arena-breach-card is-dashed" data-unit-id={row.unitId} data-row-kind={row.rowKind}>
                <div className="sbx-arena-breach-head">
                  <div className="sbx-ms-inline-title">
                    {unit && <UnitIcon u={unit} />}
                    <strong>{row.unitName}</strong>
                    <span className={`sbx-ms-pill ${TONE_CLS[meta.tone]} nw`}>{meta.text}</span>
                  </div>
                  <Link className="sbx-ms-btn nw" to={row.unitLink} data-testid={`arena-unverified-wiki-${row.unitId}`}><Icon name="book-open" /><span>查看单位百科</span></Link>
                </div>
                {row.rowKind !== 'mangonel_unavailable' && (
                  <p className="sbx-ms-muted">
                    <span className="nw">单价 <span className="num">{fmtCost(row.wall.unitCost?.cost)}</span></span> ·{' '}
                    <span className="nw">移速 <span className="num">{fmt(row.wall.effectiveSpeed, 2)} 格/秒</span></span> ·{' '}
                    <span className="nw">单程行军 <span className="num">{fmt(row.wall.travel?.gameSeconds?.[tier])} 秒</span></span>
                  </p>
                )}
                <p className="sbx-ms-muted">{meta.note}</p>
              </article>
            );
          })}
        </div>
      )}

      <ul className="sbx-arena-boundaries">{wallBreach.boundaries.map((b) => <li key={b}>{b}</li>)}</ul>
    </div>
  );
}
