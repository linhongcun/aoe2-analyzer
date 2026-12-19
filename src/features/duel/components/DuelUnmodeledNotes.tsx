/** 单位 PK 动态诚实机制提示卡（2D 实算特色机制绿卡 + 回落/未建模黄卡）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../../data';
import { collectDuelUnmodeled, partitionDuelSpecialMechanisms, type DuelUnmodeledInput, type UnmodeledMechanism } from '../../../domain/duelUnmodeled';
import { SIM2D_MAX_PER_SIDE, type Sim2dSpecialMechId, type Sim2dSpecialTelemetry, type Sim2dSummary } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText, SplitNumText } from '../../../shared/ui/widgets';
import { buildModeledMechanismView, collectUniqueHeroLimitNotices, resolveRowSpecialTelemetry } from '../logic/duelModeledCopy';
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

export function DuelUnmodeledNotes({
  entries, vgSides, group = false, usesContact, mixed = false, engineKind, activeSim2dMechs, specialTelemetry, simSummary, fallbackLimit = SIM2D_MAX_PER_SIDE, fallbackReason,
}: {
  entries: readonly DuelUnmodeledNoteEntry[]; vgSides: readonly VgSide[]; group?: boolean; usesContact?: boolean; mixed?: boolean;
  engineKind?: DuelEngineKind; activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>; specialTelemetry?: Sim2dSpecialTelemetry;
  simSummary?: Sim2dSummary; fallbackLimit?: number; fallbackReason?: Sim2dFallbackNotice['reason'];
}) {
  const allItems = collectDuelUnmodeled(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { modeled, unmodeled: items, hasRecoverable } = partitionDuelSpecialMechanisms(allItems, { engineMode, activeSim2dMechs });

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
  if (!modeled.length && !items.length && !standaloneAssumeHit.length && !vg.hasContent) return null;

  const modeledViews = modeled.map((item) => ({
    item,
    views: item.mechanisms.map((m) => buildModeledMechanismView(item, m, entries, resolveRowSpecialTelemetry(specialTelemetry?.[item.side], item.rowIndex), { simSummary, group, mixed })),
  }));
  const hasAnyInactive = modeledViews.some(({ views }) => views.some((v) => !v.active));
  const heroNotices = modeled.length > 0 ? collectUniqueHeroLimitNotices(entries) : [];

  const modeledCard = modeled.length > 0 && (
    <aside className="pk-modeled ds-subcard" data-t="pk-modeled-card" role="region" aria-label="本场已计入特色机制">
      <div className="pk-unm-head ds-row">
        <Icon name="sparkles" className="ic pk-mod-ic" />
        <div className="pk-unm-head-copy ds-flex-1">
          <div className="pk-mod-title-row ds-row-wrap">
            <h3 className="pk-unm-title">本场已计入特色机制</h3>
            <span className="pk-mod-badge ds-pill">2D 引擎实算</span>
          </div>
          <p className="pk-unm-sub ds-muted-sm">
            {hasAnyInactive
              ? '以下特色战斗机制均已接入 2D 逐单位仿真（不再列为未建模警告）；未满足触发条件或本场触发 0 次的项已标注原因：'
              : '以下特色战斗机制已在 2D 逐单位仿真中按固定数据实算生效，不再列为未建模警告：'}
          </p>
        </div>
      </div>
      <div className="pk-unm-list ds-stack-md">
        {modeledViews.map(({ item, views }) => (
          <div key={`${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}`} className="pk-unm-item ds-surface">
            <MechItemRow
              side={item.side}
              badge={item.badge}
              civ={item.civ}
              unit={item.unit}
              pills={views.map((v, i) => (
                <span
                  key={`${v.mech.kind}-${v.mech.techId ?? 'base'}-${i}`}
                  className={`pk-mod-pill ds-pill${v.active ? '' : ' is-inactive'}`}
                  data-t="pk-modeled-item"
                  data-side={item.side}
                  data-unit={item.unit.id}
                  data-mech={v.mech.sim2dMechId}
                  data-state={v.active ? 'active' : 'inactive'}
                >
                  <Icon name={v.active ? 'check' : 'ban'} className="ic" />
                  {v.pillLabel}
                </span>
              ))}
            />
            {views.map((v, i) => (
              <p key={`${v.mech.kind}-${v.mech.techId ?? 'base'}-${i}`} className="pk-unm-desc ds-text2-xs">
                {views.length > 1 && <strong>{v.baseLabel}：</strong>}
                <MechanismNoteText text={v.detail} mixedTech={mixed && v.mech.techId !== undefined} />
              </p>
            ))}
          </div>
        ))}
      </div>
      {heroNotices.map((notice) => (
        <p key={notice.key} className="pk-hero-limit-note ds-text2-xs" data-t="pk-hero-limit-note">
          <Icon name="info" className="ic" /><span><NumWrappedText text={notice.text} /></span>
        </p>
      ))}
    </aside>
  );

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
        {modeledCard}
        {assumeHitCallout}
        {vg.hasContent && (
          <aside className="pk-unmodeled ds-subcard" role="region" aria-label="本场未计入机制与专项说明">
            <VgNotes sides={vgSides} group={group} usesContact={effectiveContact} />
          </aside>
        )}
      </>
    );
  }

  const warnTitle = hasRecoverable ? '当前降级口径未计入以下特色机制，结果可能明显偏离实战' : '本场存在未计入机制，结果可能明显偏离实战';
  const subtitle = hasRecoverable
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
      {modeledCard}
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
            const hasAssumeHit = assumeHitKeys.has(`${item.side}:${item.unit.id}`);
            return (
              <div key={`${item.side}-${item.rowIndex ?? 's'}-${item.unit.id}`} className="pk-unm-item ds-surface" data-t="pk-unmodeled-item" data-side={item.side} data-unit={item.unit.id}>
                <MechItemRow
                  side={item.side}
                  badge={item.badge}
                  civ={item.civ}
                  unit={item.unit}
                  pills={item.mechanisms.map((m, i) => (
                    <span key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-pill-wrap ds-inline-sm">
                      <span className="pk-unm-pill ds-pill ds-tone-warn" data-kind={m.kind}>{m.pill}</span>
                      {hasRecoverable && m.sim2dMechId && <span className="pk-unm-rec-badge ds-pill" data-t="pk-unmodeled-recoverable-badge">2D 可实算 · 降级未计入</span>}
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
                  <p className="pk-unm-desc ds-text2-xs"><MechanismNoteText text={item.mechanisms[0]!.detail} mixedTech={mixed && item.mechanisms[0]!.techId !== undefined} /></p>
                ) : (
                  item.mechanisms.map((m, i) => (
                    <p key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-desc ds-text2-xs">
                      <strong>{m.pill}：</strong><MechanismNoteText text={m.detail} mixedTech={mixed && m.techId !== undefined} />
                    </p>
                  ))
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
