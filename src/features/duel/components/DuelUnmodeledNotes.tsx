/** 单位 PK 动态诚实机制提示卡（回落/未建模黄卡、每击命中与瓦兰吉说明；issue 2586 已将 modeledCard 迁出至 DuelMechLedger）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { DuelUnmodeledInput, UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import { isOrganGunScatter } from '../../../domain/duelUnmodeledMeta';
import { partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeledPartition';
import { SIM2D_MAX_PER_SIDE, type Sim2dSpecialMechId, type Sim2dSpecialTelemetry, type Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText, SplitNumText } from '../../../shared/ui/widgets';
import { collectDuelUnmodeledWithCivGuidance } from '../logic/duelModeledStatusCopy';
import type { DuelEngineKind, Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { prepareVgDisplay, VgNotes, type VgSide } from './VgNotes';
import '../duel-result.css';

export type DuelUnmodeledNoteEntry = DuelUnmodeledInput & { assumeHit?: boolean };

const MIXED_TECH_NUM_ATOM = String.raw`(?:[#+＋−-]\s*|×\s*)?\d+(?:\.\d+)?`;
const MIXED_TECH_NUM_PART = String.raw`${MIXED_TECH_NUM_ATOM}(?:\s*\/\s*${MIXED_TECH_NUM_ATOM}|\s*[–—]\s*${MIXED_TECH_NUM_ATOM}|-(?=\d)${MIXED_TECH_NUM_ATOM})*`;
const MIXED_TECH_UNIT_PART = String.raw`格\/秒|游戏秒|%|HP\/min\b|DPS\b|HP\/游戏分钟|HP\/游戏秒|HP\/分|HP\b|点生命|点伤害|点护甲|点|格内|格范围|格|名|次|发|层|秒|分钟|护甲|攻击|个|项|枚|箭|攻|甲|倍|档`;
const MIXED_TECH_NUM_RE = new RegExp(`(（${MIXED_TECH_NUM_PART}(?:\\s*(?:${MIXED_TECH_UNIT_PART}))?）|${MIXED_TECH_NUM_PART}(?:\\s*(?:${MIXED_TECH_UNIT_PART}))?)`, 'g');

const MechanismNoteText = ({ text, mixedTech }: { text: string; mixedTech: boolean }) =>
  mixedTech ? <SplitNumText text={text} pattern={MIXED_TECH_NUM_RE} /> : <NumWrappedText text={text} />;

function MechItemRow({ side, badge, civ, unit, pills }: { side: 'a' | 'b'; badge: string; civ: string; unit: Unit; pills: ReactNode }) {
  return (
    <div className="pk-unm-row ds-row-wrap">
      <span className={`ds-pill pk-unm-side is-${side}`}>{badge}</span>
      <span className="pk-unm-unit ds-inline-sm">
        <UnitIcon u={unit} />
        <span>{civByEn(civ)?.zh ?? civ} · {unit.zh}</span>
      </span>
      <span className="pk-unm-pills ds-inline-wrap">{pills}</span>
    </div>
  );
}

function renderCoexistingMechanism(m: UnmodeledMechanism, key: string, mixed: boolean) {
  if (m.kind === 'multi-projectile' || m.kind === 'splash') {
    const label = m.kind === 'multi-projectile' ? '额外弹丸未计入' : '波及伤害未计入';
    const body = m.kind === 'multi-projectile' ? '额外弹丸造成的伤害未计入' : '落点周围受波及的伤害未计入';
    return (
      <p key={key} className="pk-unm-desc ds-text2-xs">
        <strong>{label}：</strong>{body}{m.techId ? `（${m.pill}）` : ''}；因此上面的上限只指主弹对单个目标。
      </p>
    );
  }
  return (
    <p key={key} className="pk-unm-desc ds-text2-xs">
      <strong>{m.pill}：</strong><MechanismNoteText text={m.detail} mixedTech={mixed && m.techId !== undefined} />
    </p>
  );
}

function renderMechanismDetail(unit: Unit, m: UnmodeledMechanism, key: string, mixed: boolean) {
  if (isOrganGunScatter(unit) && m.kind === 'multi-projectile') {
    return (
      <p key={key} className="pk-unm-desc ds-text2-xs">
        <strong>风琴炮散射：</strong>目录准确度 <span className="num nw">0%</span>。主弹按每击命中主目标估算，散射弹的伤害未计入。
      </p>
    );
  }
  return (
    <p key={key} className="pk-unm-desc ds-text2-xs">
      <strong>{m.pill}：</strong><MechanismNoteText text={m.detail} mixedTech={mixed && m.techId !== undefined} />
    </p>
  );
}

export function DuelUnmodeledNotes({
  entries, vgSides, group = false, usesContact, mixed = false, engineKind, activeSim2dMechs, fallbackLimit = SIM2D_MAX_PER_SIDE, fallbackReason, fallbackNotice,
}: {
  entries: readonly DuelUnmodeledNoteEntry[]; vgSides: readonly VgSide[]; group?: boolean; usesContact?: boolean; mixed?: boolean;
  engineKind?: DuelEngineKind; activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>; specialTelemetry?: Sim2dSpecialTelemetry;
  simSummary?: Sim2dSummary; fallbackLimit?: number; fallbackReason?: Sim2dFallbackNotice['reason']; fallbackNotice?: Sim2dFallbackNotice;
}) {
  const allItems = collectDuelUnmodeledWithCivGuidance(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { unmodeled: items, hasRecoverable } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs });

  const assumeHitKeys = new Set(entries.filter((e) => e.assumeHit).map((e) => `${e.side}:${e.unit.id}`));
  const coveredKeys = new Set(items.map((item) => `${item.side}:${item.unit.id}`));
  const seenStandalone = new Set<string>();
  const standaloneAssumeHit = entries.filter((e) => {
    const k = `${e.side}:${e.unit.id}`;
    if (!e.assumeHit || coveredKeys.has(k) || seenStandalone.has(k)) return false;
    seenStandalone.add(k);
    return true;
  });

  const effectiveContact = usesContact ?? group;
  const vg = prepareVgDisplay(vgSides, { group, usesContact: effectiveContact });
  if (!items.length && !standaloneAssumeHit.length && !vg.hasContent) return null;

  const assumeHitCallout = standaloneAssumeHit.length > 0 && (
    <aside className="pk-callout is-info ds-subcard" data-t="pk-assume-hit" role="region" aria-label="按每击命中估算说明">
      {standaloneAssumeHit.map((entry) => (
        <p key={`${entry.side}-${entry.rowIndex ?? 's'}-${entry.unit.id}`} className="pk-callout-title ds-title-sm">
          <strong>{mixed ? `${entry.badge} · ${entry.unit.zh} · 按每击命中估算` : `${entry.badge} 方${entry.unit.zh} · 按每击命中估算`}</strong>
        </p>
      ))}
      <p className="pk-callout-body ds-text2-sm">
        目录准确度 <span className="num nw">0%</span> 不表示打不中。本场把每次主弹都算作命中主目标，这是主弹对单个目标的输出上限。
      </p>
    </aside>
  );

  if (!items.length) {
    return (
      <>
        {assumeHitCallout}
        {vg.hasContent && (
          <aside className="pk-unmodeled ds-subcard" role="region" aria-label="本场未计入机制与专项说明">
            <VgNotes sides={vgSides} group={group} usesContact={effectiveContact} />
          </aside>
        )}
      </>
    );
  }

  const bothOverCap = Boolean(fallbackNotice?.kind === 'over-unit-cap' && fallbackNotice.na > fallbackNotice.limit && fallbackNotice.nb > fallbackNotice.limit);
  const overCapSide = fallbackNotice?.side ?? (fallbackNotice && fallbackNotice.na > fallbackNotice.limit ? 'a' : 'b');
  const overCapCount = overCapSide === 'a' ? fallbackNotice?.na ?? 0 : fallbackNotice?.nb ?? 0;
  const exactFallbackTitle = fallbackNotice
    ? fallbackNotice.kind === 'static-fallback'
      ? '静态对照未计入以下效果'
      : '快速解析未计入以下效果'
    : null;
  const warnTitle = exactFallbackTitle ?? (hasRecoverable ? '当前降级口径未计入以下特色机制，结果可能明显偏离实战' : '本场存在未计入机制，结果可能明显偏离实战');
  const subtitle = fallbackNotice?.kind === 'over-unit-cap'
    ? bothOverCap
      ? `A 方有 ${fallbackNotice.na} 个实体，B 方有 ${fallbackNotice.nb} 个实体。两侧均需减至 ${fallbackNotice.limit} 个以内才可使用 2D 仿真。`
      : `${overCapSide.toUpperCase()} 方有 ${overCapCount} 个实体。减至 ${fallbackNotice.limit} 个以内可使用 2D 仿真。`
    : fallbackNotice?.kind === 'worker-error'
      ? '本次 2D 推演超时或异常，已改用快速解析。可重新尝试 2D 推演。'
      : fallbackNotice?.kind === 'static-fallback'
        ? '静态对照只按理论单目标口径估算，以下效果未计入。'
        : hasRecoverable
    ? fallbackReason === 'worker-error'
      ? '本次 2D 后台推演超时或异常，已自动回落快速解析引擎；标有「2D 可实算 · 降级未计入」的机制当前未计入，可重新尝试 2D 推演或适当减少兵力后重算：'
      : engineKind === 'analytic-fallback'
        ? `本场单侧人数超过 2D 仿真上限（每侧最多 ${fallbackLimit} 人），已自动回落快速解析引擎；标有「2D 可实算 · 降级未计入」的机制当前未计入，将单侧人数调至 ${fallbackLimit} 以内即可启用 2D 实算：`
        : '当前对阵已回落静态对照，标有「2D 可实算 · 降级未计入」的机制当前未计入：'
    : vg.hasContent
      ? '已合并展示本场未建模机制与瓦兰吉卫队专项说明（同项去重，不重复刷屏）：'
      : mixed
        ? '混编按参战兵种去重汇总；无特殊机制的常规兵种不产生冗余告警：'
        : '以下参战单位包含当前模拟未建模的核心战斗机制，请结合机制差异判断实战克制：';

  return (
    <>
      {assumeHitCallout}
      <aside className="pk-unmodeled is-warn ds-subcard" data-t="pk-unmodeled" role="region" aria-label="本场未计入机制与专项说明">
        <div className="pk-unm-head ds-row">
          <Icon name="triangle-alert" className="ic" />
          <div className="pk-unm-head-copy ds-flex-1">
            <h3 className="pk-unm-title">{warnTitle}</h3>
            <p className="pk-unm-sub ds-muted-sm"><NumWrappedText text={subtitle} /></p>
          </div>
        </div>
        <div className="pk-unm-list ds-stack-md">
          {items.map((item) => {
            const organScatter = isOrganGunScatter(item.unit) && item.mechanisms.some((m) => m.kind === 'multi-projectile');
            const hasAssumeHit = !organScatter && assumeHitKeys.has(`${item.side}:${item.unit.id}`);
            return (
              <div key={`${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}`} className="pk-unm-item" data-t="pk-unmodeled-item" data-side={item.side} data-unit={item.unit.id}>
                <MechItemRow
                  side={item.side}
                  badge={item.badge}
                  civ={item.civ}
                  unit={item.unit}
                  pills={item.mechanisms.map((m, i) => (
                    <span key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-pill-wrap ds-inline-sm">
                      <span className="pk-unm-pill ds-pill ds-tone-warn" data-kind={m.kind}>
                        {isOrganGunScatter(item.unit) && m.kind === 'multi-projectile' ? '风琴炮散射' : m.pill}
                      </span>
                      {hasRecoverable && m.sim2dMechId && <span className="pk-unm-rec-badge ds-pill" data-t="pk-unmodeled-recoverable-badge">仅 2D 实算</span>}
                    </span>
                  ))}
                />
                {hasAssumeHit ? (
                  <>
                    <p className="pk-unm-desc ds-text2-xs" data-t="pk-assume-hit-inline">
                      <strong>主弹 · 按每击命中估算：</strong>目录准确度 <span className="num nw">0%</span> 不表示打不中。本场把每次主弹都算作命中主目标，这是主弹对单个目标的输出上限。
                    </p>
                    {item.mechanisms.map((m, i) => renderCoexistingMechanism(m, `${m.kind}-${m.techId ?? 'base'}-${i}`, mixed))}
                  </>
                ) : item.mechanisms.length === 1 ? (
                  renderMechanismDetail(item.unit, item.mechanisms[0]!, `${item.mechanisms[0]!.kind}-${item.mechanisms[0]!.techId ?? 'base'}-single`, mixed)
                ) : (
                  item.mechanisms.map((m, i) => renderMechanismDetail(item.unit, m, `${m.kind}-${m.techId ?? 'base'}-${i}`, mixed))
                )}
              </div>
            );
          })}
        </div>
        {vg.hasContent && <VgNotes sides={vgSides} group={group} usesContact={effectiveContact} embedded />}
      </aside>
    </>
  );
}
