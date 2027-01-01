/**
 * issue 2616：统一「机制核算与边界」区块（结果根 L1 直系透明底顶边分隔区）。
 * 三层结构：① 置顶常显不可折叠风险提示（未建模/降级漏算/关闭友伤/0% 准确度）
 * ② 中部终局累计实算芯片（含实算友伤摘要）+ 默认折叠 4 列分侧明细表
 * ③ 底部默认折叠「已计入规则口径」（6 类静态规则 + 瓦兰吉产金估算）。
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { collectDuelUnmodeledWithCivGuidance } from '../logic/duelModeledStatusCopy';
import { partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeledPartition';
import { formatHp } from '../../../domain/hpFormat';
import { SIM2D_MAX_PER_SIDE, type Sim2dSpecialMechId, type Sim2dSpecialTelemetry, type Sim2dSummary } from '../../../domain/sim2d/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { SplitNumText } from '../../../shared/ui/widgets';

const DUEL_MECH_NUM_RE = /((?:[#+＋−-]\s*|×\s*)?\d+(?:\.\d+)?(?:\s*\/\s*(?:[#+＋−-]\s*|×\s*)?\d+(?:\.\d+)?|\s*[–—]\s*(?:[#+＋−-]\s*|×\s*)?\d+(?:\.\d+)?|-(?=\d)(?:[#+＋−-]\s*|×\s*)?\d+(?:\.\d+)?)*(?:\s*(?:%|点|秒|分钟|发|次|处|人|层|项|格|攻|甲|木|食|金|倍|HP\/min\b|DPS\b|HP\b))?)/g;
const DuelNumText = ({ text }: { readonly text: string }) => <SplitNumText text={text} pattern={DUEL_MECH_NUM_RE} />;
import { buildDuelMechLedgerModel, type LedgerGarrisonEntry } from '../logic/duelMechLedgerView';
import { resolveDuelRiskAnchorLabel } from '../logic/duelPanelState';
import type { FriendlyFireResultView } from '../logic/friendlyFireView';
import type { DuelEngineKind, Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { DuelUnmodeledNotes, type DuelUnmodeledNoteEntry } from './DuelUnmodeledNotes';
import { prepareVgDisplay, VgNotes, type VgSide } from './VgNotes';
import '../duel-mech-ledger.css';

export interface DuelMechanicsBoxProps {
  readonly entries: readonly DuelUnmodeledNoteEntry[];
  readonly garrisonEntries?: readonly LedgerGarrisonEntry[];
  readonly vgSides: readonly VgSide[];
  readonly group?: boolean;
  readonly usesContact?: boolean;
  readonly mixed?: boolean;
  readonly engineKind?: DuelEngineKind;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly simSummary?: Sim2dSummary;
  readonly fallbackLimit?: number;
  readonly fallbackReason?: Sim2dFallbackNotice['reason'];
  readonly fallbackNotice?: Sim2dFallbackNotice;
  readonly hasRamGarrison?: boolean;
  readonly friendlyFireOnAllies?: boolean;
  readonly hasModeledSplash?: boolean;
  readonly friendlyFireResult?: FriendlyFireResultView | null;
  readonly onRestoreFriendlyFire?: () => void;
  readonly staticNotes?: ReactNode;
  readonly hasStaticNotes?: boolean;
  readonly onSwitchToMix?: () => void;
}

export function jumpToDuelMechBox(): void {
  const target = document.getElementById('duel-mech-box-title') ?? document.getElementById('duel-mech-box');
  if (!target) return;
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const topbar = document.querySelector('header.topbar');
  const safeTop = (topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0) + 12;
  const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - safeTop);
  window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  target.focus({ preventScroll: true });
}

export function computeDuelRiskAnchor(params: {
  readonly entries: readonly DuelUnmodeledNoteEntry[];
  readonly engineKind?: DuelEngineKind;
  readonly activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  readonly friendlyFireOnAllies?: boolean;
  readonly hasModeledSplash?: boolean;
}): string | null {
  const allItems = collectDuelUnmodeledWithCivGuidance(params.entries, {
    omitModeledMeleeTrample: true,
    omitModeledRangedSplash: true,
    omitModeledPassThrough: true,
  });
  const engineMode = params.engineKind === 'sim2d' ? 'sim2d' : params.engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { unmodeled, hasRecoverable } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs: params.activeSim2dMechs });
  const hasAssumeHit = params.entries.some((e) => e.assumeHit);
  const ffOff = params.engineKind === 'sim2d' && params.friendlyFireOnAllies === false && Boolean(params.hasModeledSplash);
  return resolveDuelRiskAnchorLabel({
    hasUnmodeled: unmodeled.length > 0 && !hasRecoverable,
    hasFallbackRecoverable: hasRecoverable,
    ffOff,
    hasAssumeHit,
  });
}

export function DuelMechanicsBox(props: DuelMechanicsBoxProps) {
  const {
    entries, garrisonEntries, vgSides, group = false, usesContact, mixed = false, engineKind, activeSim2dMechs,
    specialTelemetry, simSummary, fallbackLimit = SIM2D_MAX_PER_SIDE, fallbackReason, fallbackNotice, hasRamGarrison = false,
    friendlyFireOnAllies = true, hasModeledSplash = false, friendlyFireResult, onRestoreFriendlyFire,
    staticNotes, hasStaticNotes = false, onSwitchToMix,
  } = props;
  const [detailsOpen, setDetailsOpen] = useState(false);

  const effectiveContact = usesContact ?? group;
  const allItems = collectDuelUnmodeledWithCivGuidance(entries, {
    omitModeledMeleeTrample: true,
    omitModeledRangedSplash: true,
    omitModeledPassThrough: true,
  });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { unmodeled } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs });
  const hasAssumeHit = entries.some((e) => e.assumeHit);
  const ffOff = engineKind === 'sim2d' && !friendlyFireOnAllies && hasModeledSplash;
  const ramEntry = !mixed ? entries.find((e) => e.unit.id === 1258 || e.unit.id === 422 || e.unit.id === 548) : undefined;
  const hasRamGarrisonFallback = Boolean(
    fallbackReason === 'worker-error' &&
      (hasRamGarrison || simSummary?.a.garrison?.some((g) => g.sourceType === 'ram') || simSummary?.b.garrison?.some((g) => g.sourceType === 'ram')),
  );
  const hasAnyRisk = unmodeled.length > 0 || hasAssumeHit || ffOff || hasRamGarrisonFallback;

  const ledger = buildDuelMechLedgerModel({
    entries, garrisonEntries, group, mixed, engineKind, activeSim2dMechs, specialTelemetry, simSummary,
  });
  const hasFfActual = engineKind === 'sim2d' && friendlyFireOnAllies && Boolean(friendlyFireResult?.anyFriendlyFire);
  const hasLayer2 = ledger.hasContent || hasFfActual;

  const vgDisplay = prepareVgDisplay(vgSides, { group, usesContact: effectiveContact });
  const hasLayer3 = hasStaticNotes || vgDisplay.hasContent;

  if (!hasAnyRisk && !hasLayer2 && !hasLayer3 && !ramEntry) return null;

  const hasLedgerChips = ledger.chipsA.length > 0 || ledger.chipsB.length > 0;

  return (
    <section
      id="duel-mech-box"
      className="duel-mech-box"
      data-t="duel-mech-box"
      aria-labelledby="duel-mech-box-title"
    >
      <div className="duel-mech-box-head">
        <h3 id="duel-mech-box-title" className="duel-mech-box-title" tabIndex={-1}>
          机制核算与边界
        </h3>
        {hasLayer2 && engineKind === 'sim2d' && (
          <p className="duel-mech-box-sub">双方终局累计 · 拖动回放不会改变下列数值。</p>
        )}
      </div>

      {hasAnyRisk && (
        <div className="duel-mech-risk-zone" data-t="duel-mech-risk">
          <div className="duel-mech-risk-head">
            <Icon name="triangle-alert" className="ic" />
            <strong>结果可能偏离实战</strong>
          </div>
          <DuelUnmodeledNotes
            group={group}
            usesContact={effectiveContact}
            mixed={mixed}
            entries={entries}
            vgSides={[]}
            engineKind={engineKind}
            activeSim2dMechs={activeSim2dMechs}
            specialTelemetry={specialTelemetry}
            simSummary={simSummary}
            fallbackLimit={fallbackLimit}
            fallbackReason={fallbackReason}
            fallbackNotice={fallbackNotice}
          />
          {hasRamGarrisonFallback && (
            <p className="duel-mech-ram-fallback" data-t="duel-ram-gar-fallback">
              未能模拟冲车驻军：车内庇护、步兵移速与拆建筑增伤、车毁满血弹出均未计入。
            </p>
          )}
          {ffOff && (
            <div className="ff-off-banner duel-mech-ff-off" role="status" data-t="duel-ff-off-banner">
              <div className="ff-off-body">
                <p className="ff-head-line">
                  <Icon name="triangle-alert" className="ic ff-warn-ic" />
                  <strong>已关闭远程溅射友伤。</strong>{' '}
                  <span className="ff-badge is-warn">仅供对照</span>
                </p>
                <p className="ff-off-text">当前按完全避开己方估算，仅供对照手动微操避伤收益。</p>
              </div>
              {onRestoreFriendlyFire && (
                <button type="button" className="ff-restore-btn" data-t="duel-ff-restore" onClick={onRestoreFriendlyFire}>
                  <Icon name="rotate-ccw" className="ic" />
                  <span>恢复真实友伤</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {hasLayer2 && (
        <div className="duel-ledger pk-modeled duel-mech-layer2" data-t="pk-modeled-card">
          {hasLedgerChips && (
            <div className="duel-ledger-chips-group">
              {([['a', ledger.chipsA], ['b', ledger.chipsB]] as const).map(([side, chips]) =>
                chips.length > 0 ? (
                  <div key={side} className="duel-ledger-side-row">
                    <span className={`duel-ledger-side-tag is-${side}`}>{side.toUpperCase()}</span>
                    <div className="duel-ledger-chip-list">
                      {chips.map((chip) => (
                        <span
                          key={chip.key}
                          className={`duel-ledger-chip is-${chip.tone}`}
                          data-t="pk-modeled-item"
                          data-side={chip.side}
                          {...(chip.unitId !== undefined ? { 'data-unit': chip.unitId } : {})}
                          {...(chip.mechId ? { 'data-mech': chip.mechId } : {})}
                          data-state={chip.active ? 'active' : 'inactive'}
                        >
                          <Icon name={chip.neutralInfo ? 'info' : chip.active ? 'check' : 'ban'} className="ic" />
                          <span><DuelNumText text={chip.label} /></span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          )}

          {hasFfActual && friendlyFireResult && (
            <div className="duel-mech-ff-box" data-t="duel-ff-summary" role="region" aria-label="本场远程溅射友军误伤统计">
              <p className="duel-mech-ff-lead">
                <Icon name="crosshair" className="ic" />
                <strong>友伤单独统计，不计入对敌输出和击杀。</strong>
              </p>
              <div className="duel-ledger-chips-group">
                {friendlyFireResult.sides.map((s) => (
                  <div key={s.side} className="duel-ledger-side-row" data-t={`duel-ff-side-${s.side}`}>
                    <span className={`duel-ledger-side-tag is-${s.side}`}>{s.side.toUpperCase()}</span>
                    <div className="duel-ledger-chip-list">
                      <span className="duel-ledger-chip is-warn" data-t={`duel-ff-dmg-${s.side}`}>
                        友伤 <span className="num nw">{formatHp(s.totalDamage)} 点</span>
                      </span>
                      {s.totalKills > 0 && (
                        <span className="duel-ledger-chip is-warn" data-t={`duel-ff-kills-${s.side}`}>
                          误杀 <span className="num nw">{s.totalKills} 人</span>
                        </span>
                      )}
                      {s.civReduced && (
                        <span className="duel-ledger-chip is-good" data-t={`duel-ff-jurchen-${s.side}`}>
                          女真减免 <span className="num nw">-50%</span>
                        </span>
                      )}
                      {s.sources.map((src) => (
                        <span key={`${s.side}-${src.rowIndex}`} className="duel-ledger-chip is-neutral" data-t={`duel-ff-src-${s.side}-${src.rowIndex}`}>
                          <UnitIcon u={src.unit} />
                          <span>{src.label}：<span className="num nw">{formatHp(src.damage)} 点</span></span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ledger.tableRows.length > 0 && (
            <details
              className="duel-mech-details"
              data-t="duel-ledger-disclosure"
              open={detailsOpen}
              onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
            >
              <summary className="duel-mech-summary">
                <span>{detailsOpen ? '收起明细' : '查看分侧明细'}</span>
                <Icon name="chevron-down" className="ic duel-mech-chevron" />
              </summary>
              <div className="duel-ledger-table-wrap" role="region" aria-label="分侧机制明细表" tabIndex={0}>
                <table className="duel-ledger-table" data-t="duel-ledger-table">
                  <thead>
                    <tr>
                      <th>阵营</th>
                      <th>单位 / 机制</th>
                      <th className="is-num">实算贡献</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.tableRows.map((row) => (
                      <tr key={row.key} data-kind={row.kind} data-side={row.side} data-status={row.status}>
                        <td data-label="阵营">
                          <span className={`duel-ledger-side-tag is-${row.side}`}>{row.sideBadge}</span>
                        </td>
                        <td data-label="单位 / 机制">
                          <span className="duel-ledger-unit-name">
                            {row.unit && <UnitIcon u={row.unit} />}
                            <span>{row.unitTitle} · {row.mechLabel}</span>
                          </span>
                          <span className="duel-ledger-row-note">{row.rowNote}</span>
                          {row.detail && (
                            <p className="duel-ledger-detail"><DuelNumText text={row.detail} /></p>
                          )}
                        </td>
                        <td data-label="实算贡献" className="is-num">
                          <DuelNumText text={row.contribution} />
                        </td>
                        <td data-label="状态">
                          <span
                            className={`duel-ledger-status${row.status === 'triggered' ? ' is-triggered' : row.status === 'triggered-zero' ? ' is-zero' : row.status === 'no-data' || row.status === 'fallback-no-data' ? ' is-no-data' : ' is-idle'}`}
                          >
                            {row.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          {ledger.heroNotices.map((notice) => (
            <p key={notice.key} className="duel-ledger-hero-note" data-t="pk-hero-limit-note">
              <Icon name="info" className="ic" />
              <span><DuelNumText text={notice.text} /></span>
            </p>
          ))}
        </div>
      )}

      {hasLayer3 && (
        <details className="duel-mech-details duel-mech-rules-details" data-t="duel-mech-rules">
          <summary className="duel-mech-summary">
            <span>已计入规则口径</span>
            <Icon name="chevron-down" className="ic duel-mech-chevron" />
          </summary>
          <div className="duel-mech-rules-body">
            {staticNotes}
            {vgDisplay.hasContent && <VgNotes sides={vgSides} group={group} usesContact={effectiveContact} />}
          </div>
        </details>
      )}
      {ramEntry && (
        <div className="duel-mech-ram-guide" data-t="duel-ram-guide">
          <p className="duel-mech-ram-guide-text">当前按空车计算。要让步兵进车，请切换到混编。</p>
          <div className="duel-mech-ram-guide-links">
            {onSwitchToMix ? (
              <button type="button" className="duel-mech-ram-guide-btn" onClick={onSwitchToMix}>切换到混编</button>
            ) : (
              <Link className="duel-mech-ram-guide-btn" to="/duel?m=mix">切换到混编</Link>
            )}
            <Link className="duel-mech-ram-guide-btn" to={`/siege?unit=${ramEntry.unit.id}`}>试算拆建筑</Link>
          </div>
        </div>
      )}
    </section>
  );
}
