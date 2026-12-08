/**
 * 沙盘阿拉伯半岛 1v1 展开态策略面板（Tier 2A 懒包，issue 1989）。
 * 严禁导入 mapAnalysis barrel、relicIncome 或竞技场模块；承载行军窗口与四态外部骚扰联动。
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { MAX_HARASSMENT_EVENTS, type HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { BUILD_MAP_TIER_LABELS } from '../../../domain/buildMapEnv';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { AGE_SHORT_ZH, AGE_ZH } from '../../../domain/ratings';
import { buildSandboxArabiaStrategyModel, type SandboxStrategyAge } from '../../../domain/sandboxArabiaStrategy';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

const fmt = (val: number | null | undefined, maxDecimals = 1) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: maxDecimals }));
const fmtTiles = (val: number | null | undefined) => (val == null ? '—' : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 }));

interface SandboxArabiaStrategyPanelProps {
  readonly model: MapPhysicalModel;
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly tier: DistanceTier;
  readonly age: SandboxStrategyAge;
  readonly planTargetAge: SandboxStrategyAge;
  readonly isAgeOverridden: boolean;
  readonly hasInvalidHarassment: boolean;
  readonly harassmentEvents: readonly HarassmentEvent[];
  readonly onAgeChange: (age: SandboxStrategyAge) => void;
  readonly onResetAge: () => void;
  readonly onAddGoldRelocate?: () => void;
  readonly onRevealHarassment?: () => void;
}

export default function SandboxArabiaStrategyPanel({
  model,
  core,
  trees,
  civ,
  tier,
  age,
  planTargetAge,
  isAgeOverridden,
  hasInvalidHarassment,
  harassmentEvents,
  onAgeChange,
  onResetAge,
  onAddGoldRelocate,
  onRevealHarassment,
}: SandboxArabiaStrategyPanelProps) {
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const strategy = useMemo(() => buildSandboxArabiaStrategyModel({ model, core, trees, civ, tier, age }), [model, core, trees, civ, tier, age]);
  const tierLabel = BUILD_MAP_TIER_LABELS[tier];
  const ageLabel = AGE_ZH[age] ?? `${age}时代`;
  const planAgeShort = AGE_SHORT_ZH[planTargetAge] ?? `${planTargetAge}`;
  const hasGoldRelocate = harassmentEvents.some((ev) => ev.type === 'gold_relocate');
  const atMaxEvents = harassmentEvents.length >= MAX_HARASSMENT_EVENTS;

  const handleState0InvalidDraft = () => {
    setActionFeedback('外部骚扰面板含未修正草稿，已定位至外部骚扰面板，请先修正后再一键追加。');
    onRevealHarassment?.();
  };

  const handleState1Add = () => {
    onAddGoldRelocate?.();
    setActionFeedback('已添加「12:00 主金被压转次金（补采矿场 · 副金）」，已在外部骚扰面板展开实算。');
  };

  const handleState2Reveal = () => {
    onRevealHarassment?.();
    setActionFeedback('已定位至外部骚扰面板中已添加的「主金被压转次金」情景。');
  };

  const handleState3Reveal = () => {
    onRevealHarassment?.();
    setActionFeedback('已定位至外部骚扰面板，请移除 1 条事件后再带入主金转次金。');
  };

  const heroGameSec = strategy.scoutHero.travel.gameSeconds?.[tier] ?? null;
  const heroRealSec = strategy.scoutHero.travel.realSeconds?.[tier] ?? null;
  const darkGameSec = strategy.darkScoutTravel.gameSeconds?.[tier] ?? null;
  const darkRealSec = strategy.darkScoutTravel.realSeconds?.[tier] ?? null;
  const relocGameSec = strategy.goldRelocate.villagerTravel.gameSeconds?.[tier] ?? null;
  const relocRealSec = strategy.goldRelocate.villagerTravel.realSeconds?.[tier] ?? null;
  const relocRange = strategy.goldRelocate.mainToSecondaryRange;

  return (
    <div className="sbx-ms-panel" data-testid="arabia-strategy-panel">
      <div className="sbx-ms-ctx-bar">
        <div className="sbx-ms-ctx-head">
          <span className="sbx-ms-ctx-sync">
            同步沙盘：<strong>{strategy.civZh}</strong> · {model.name} <span className="num nw">1v1</span> · {tierLabel}档
          </span>
          <Link className="sbx-ms-phys-link nw" to={strategy.physicalHref} data-testid="sbx-ms-physical-link">
            <span>查看{model.name}物理模型</span>
            <Icon name="arrow-right" />
          </Link>
        </div>

        <div className="sbx-ms-ctx-controls">
          <span className="sbx-ms-ctl-label">参照时代</span>
          <AgePicker
            variant="inline"
            inlineStyle="segmented"
            compact
            className="sbx-ms-age-picker"
            label="阿拉伯策略参照时代"
            value={String(age)}
            options={buildAgeOptions([2, 3, 4], { short: true })}
            onChange={(v) => onAgeChange(Number(v) as SandboxStrategyAge)}
          />
          {isAgeOverridden ? (
            <button type="button" className="sbx-ms-ghost-btn nw" onClick={onResetAge} data-testid="sbx-ms-reset-age">
              <Icon name="rotate-ccw" />
              <span>恢复跟随{planAgeShort}</span>
            </button>
          ) : (
            <span className="sbx-ms-follow-tag nw">跟随方案</span>
          )}
        </div>
      </div>

      {strategy.isGeneric && (
        <div className="sbx-ms-banner is-info" role="status" data-testid="sbx-ms-generic-note">
          <Icon name="info" />
          <span>当前为通用文明基线（不含单文明移速或科技树加成）；按标准斥候骑兵、步弓手、骑士与村民移速实算。</span>
        </div>
      )}

      <section className="sbx-ms-block" aria-labelledby="sbx-arabia-travel-h">
        <header className="sbx-ms-block-head">
          <h3 id="sbx-arabia-travel-h">双方 TC 间直线下界行军到达窗口</h3>
          <div className="sbx-ms-badges">
            <span className="sbx-ms-pill nw">.dat 移速 · {ageLabel}</span>
            <span className="sbx-ms-pill is-neutral nw">
              {strategy.calibration.state === 'calibrated' ? (
                <>
                  直线下界 · <span className="num nw">{strategy.calibration.sampleMatchCount} 局</span>排位实测分位
                </>
              ) : strategy.calibration.sampleMatchCount > 0 ? (
                <>
                  直线下界 · <span className="num nw">{strategy.calibration.sampleMatchCount} 局</span>同版实测
                </>
              ) : (
                '直线下界 · 脚本参考'
              )}
            </span>
          </div>
        </header>

        <div className="sbx-ms-hero-bar">
          <div className="sbx-ms-hero-left">
            {strategy.scoutUnit && <UnitIcon u={strategy.scoutUnit} />}
            <div>
              <div className="sbx-ms-hero-title">{strategy.scoutUnitName}单程直驱敌 TC</div>
              <div className="sbx-ms-hero-sub">
                己方 TC 边缘
                <Icon name="arrow-right" className="ic sbx-ms-mini-ic" />
                敌方 TC 边缘 · <span className="num nw">{fmtTiles(strategy.tcDistanceTiles)} 格</span>（{tierLabel}档）
              </div>
            </div>
          </div>
          <div className="sbx-ms-hero-metric">
            <strong className="num nw">{fmt(heroGameSec)} 秒</strong>
            <span className="num nw">实时 {fmt(heroRealSec)} 秒</span>
          </div>
        </div>

        <div className="sbx-ms-unit-grid" data-testid="arabia-travel-grid">
          {strategy.unitRows.map((row) => {
            const gs = row.travel.gameSeconds;
            const rs = row.travel.realSeconds;
            return (
              <div key={row.kind} className="sbx-ms-unit-card" data-unit-id={row.unitId}>
                <div className="sbx-ms-unit-head">
                  {row.unit && <UnitIcon u={row.unit} />}
                  <div className="sbx-ms-unit-name">
                    <strong>{row.unitName}</strong>
                    <span className="sbx-ms-muted num nw">{fmt(row.speed, 2)} 格/秒</span>
                  </div>
                  <strong className="sbx-ms-unit-sec num nw">{fmt(gs?.[tier])} 秒</strong>
                </div>
                <p className="sbx-ms-unit-sub">
                  <span className="num nw">实时 {fmt(rs?.[tier])} 秒</span>
                  <span aria-hidden="true"> · </span>
                  <span className="num nw">
                    区间 {fmt(gs?.min)}–{fmt(gs?.max)} 秒
                  </span>
                </p>
              </div>
            );
          })}
        </div>

        {strategy.hiddenUnits.length > 0 && (
          <div className="sbx-ms-hidden-notes" data-testid="arabia-hidden-units">
            {strategy.hiddenUnits.map((note) => (
              <p key={note.unitId} className="sbx-ms-muted">
                {note.reasonZh}
              </p>
            ))}
          </div>
        )}

        <p className="sbx-ms-dark-ref">
          黑暗开局初始侦察参考（<span className="num nw">{fmt(strategy.darkScoutSpeed, 2)} 格/秒</span>）：当前档单程{' '}
          <strong className="num nw">{fmt(darkGameSec)} 秒</strong>（<span className="num nw">实时 {fmt(darkRealSec)} 秒</span>）。
        </p>

        <footer className="sbx-ms-block-foot">
          <div className="sbx-ms-banner is-warn">
            <Icon name="triangle-alert" />
            <span>{strategy.straightLineNoticeZh}</span>
          </div>
          <Link className="sbx-ms-btn nw" to={`/unit/${strategy.scoutUnitId}`} data-testid="arabia-scout-wiki-link">
            <Icon name="book-open" />
            <span>查看初始侦察百科</span>
          </Link>
        </footer>
      </section>

      <section className="sbx-ms-block" aria-labelledby="sbx-arabia-gold-h" data-testid="arabia-gold-relocate">
        <header className="sbx-ms-block-head">
          <h3 id="sbx-arabia-gold-h" className="sbx-ms-inline-arrow">
            主金
            <Icon name="arrow-right" className="ic sbx-ms-mini-ic" />
            备用金单程转场下界
          </h3>
          <span className="sbx-ms-pill is-link nw">与外部骚扰同源</span>
        </header>

        <div className="sbx-ms-reloc-row">
          <div className="sbx-ms-reloc-metrics">
            <div className="sbx-ms-reloc-main">
              <strong className="num nw">{fmtTiles(strategy.goldRelocate.mainToSecondaryTiles)} 格</strong>
              <span aria-hidden="true"> · </span>
              <span>
                村民单程 <strong className="num nw">{fmt(relocGameSec)} 秒</strong>（<span className="num nw">实时 {fmt(relocRealSec)} 秒</span>）
              </span>
            </div>
            <p className="sbx-ms-muted">
              副金回 TC 单程 <span className="num nw">{fmtTiles(strategy.goldRelocate.secondaryToTcTiles)} 格</span>
              {relocRange && (
                <>
                  {' '}
                  · 转场区间{' '}
                  <span className="num nw">
                    {fmtTiles(relocRange.min)}–{fmtTiles(relocRange.max)} 格
                  </span>
                  （{tierLabel}档）
                </>
              )}
            </p>
          </div>

          <div className="sbx-ms-reloc-actions">
            {hasInvalidHarassment ? (
              <button type="button" className="sbx-ms-btn" onClick={handleState0InvalidDraft} data-testid="arabia-reloc-invalid-btn">
                <Icon name="triangle-alert" />
                <span>定位至外部骚扰面板修正草稿</span>
              </button>
            ) : hasGoldRelocate ? (
              <button type="button" className="sbx-ms-btn" onClick={handleState2Reveal} data-testid="arabia-reloc-view-btn">
                <Icon name="eye" />
                <span>查看已添加的主金转次金情景</span>
              </button>
            ) : atMaxEvents ? (
              <div className="sbx-ms-reloc-btn-group">
                <button type="button" className="sbx-ms-btn is-primary" disabled data-testid="arabia-reloc-add-btn">
                  <Icon name="shield-half" />
                  <span>带入外部骚扰：模拟主金被压转次金</span>
                </button>
                <button type="button" className="sbx-ms-btn" onClick={handleState3Reveal} data-testid="arabia-reloc-goto-btn">
                  <Icon name="arrow-right" />
                  <span>前往外部骚扰面板</span>
                </button>
              </div>
            ) : (
              <button type="button" className="sbx-ms-btn is-primary" onClick={handleState1Add} data-testid="arabia-reloc-add-btn">
                <Icon name="shield-half" />
                <span>带入外部骚扰：模拟主金被压转次金</span>
              </button>
            )}
          </div>
        </div>

        {hasInvalidHarassment && (
          <div className="sbx-ms-banner is-warn" role="status" data-testid="arabia-reloc-invalid-note">
            <Icon name="triangle-alert" />
            <span>外部骚扰面板含未修正草稿，请先修正后再一键追加主金转次金情景。</span>
          </div>
        )}
        {!hasInvalidHarassment && !hasGoldRelocate && atMaxEvents && (
          <div className="sbx-ms-banner is-warn" role="status" data-testid="arabia-reloc-limit-note">
            <Icon name="triangle-alert" />
            <span>外部骚扰已达 4 条上限，请先在外部骚扰面板移除 1 条后再带入主金转次金。</span>
          </div>
        )}
        {actionFeedback && (
          <p className="sbx-ms-feedback" role="status" data-testid="arabia-reloc-feedback">
            {actionFeedback}
          </p>
        )}

        <p className="sbx-ms-muted sbx-ms-foot-note">
          含绕行的 8 邻接可通行路径、开放地形高地起伏、主金暴露占比及 <span className="num nw">1v1–4v4</span> 多规模实测保留在地图页：
          <Link className="ulink" to={strategy.physicalHref}>
            前往查看{model.name}物理模型
          </Link>
          。
        </p>
      </section>
    </div>
  );
}
