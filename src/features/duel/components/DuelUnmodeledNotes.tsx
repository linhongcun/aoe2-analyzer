/**
 * issue 1296 / issue 2017：单位 PK 动态诚实机制提示卡。
 * 2D 引擎实算首批 7 类特色机制时渲染绿色「本场已计入特色机制」卡片并从黄卡移出；
 * 回落解析/静态引擎时撤绿卡并恢复黄卡（严格保留 data-t="pk-unmodeled"）与「2D 可实算 · 降级未计入」徽标。
 */
import { civByEn } from '../../../data';
import {
  collectDuelUnmodeled,
  partitionDuelSpecialMechanisms,
  type DuelUnmodeledInput,
  type UnmodeledMechanism,
} from '../../../domain/duelUnmodeled';
import {
  SIM2D_MAX_PER_SIDE,
  type Sim2dSideSpecialTelemetry,
  type Sim2dSpecialMechId,
  type Sim2dSpecialTelemetry,
} from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { DuelEngineKind, Sim2dFallbackNotice } from '../logic/sim2dAdapter';
import { prepareVgDisplay, VgNotes, type VgSide } from './VgNotes';
import '../unmodeled-notes.css';

export type DuelUnmodeledNoteEntry = DuelUnmodeledInput & {
  /** issue 1322：目录准确度 0% 的特殊远程单位，本场按每击命中主目标估算 */
  assumeHit?: boolean;
};

const fmtInt = (v: number) => String(Math.max(0, Math.round(v)));
const fmtSec = (v: number) => String(Number(v.toFixed(1)));

function modeledPillLabel(m: UnmodeledMechanism, unit: Unit): string {
  const id = m.sim2dMechId;
  const suffix = m.techId ? m.pill.slice(m.pill.indexOf(' · ')) : '';
  if (id === 'charge-attack') return `蓄力增伤攻击${suffix}`;
  if (id === 'dismount') return '阵亡下马二阶段';
  if (id === 'regen') return `战斗生命回复${suffix}`;
  if (id === 'armor-strip') return '撕裂护甲';
  if (id === 'kill-scaling') return unit.id === 1949 || unit.id === 1951 ? '击杀属性成长' : '击杀攻击成长';
  if (id === 'secondary-projectile') return `独立副弹丸${suffix}`;
  if (id === 'dodge-shield') return '充能躲箭盾';
  if (id === 'hussite-cover') return '后排远程减伤 50%';
  return m.pill;
}

function modeledDetailText(m: UnmodeledMechanism, unit: Unit, tel?: Sim2dSideSpecialTelemetry): string {
  const id = m.sim2dMechId;
  if (id === 'charge-attack') {
    const isComitatenses = m.techId === 884;
    const bonus = isComitatenses ? 5 : (unit.maxCharge ?? 0);
    const dur = isComitatenses
      ? 20
      : unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0);
    const hits = fmtInt(tel?.chargeHits ?? 0);
    return `按 ${fmtSec(dur)} 秒周期蓄满 +${fmtInt(bonus)} 额外近战爆发；本场累计触发蓄力重击 ${hits} 次。`;
  }
  if (id === 'dismount') {
    return `骑乘阵亡后原地生成下马步兵续战并继承本方步兵科技；本场实算下马 ${fmtInt(tel?.dismountCount ?? 0)} 次，下马阶段续战输出 ${fmtInt(tel?.dismountDamage ?? 0)} 点伤害。`;
  }
  if (id === 'regen') {
    return `作战全程按周期持续恢复生命（不超过生命上限）；本场累计回复 ${fmtInt(tel?.regenHealed ?? 0)} 点生命。`;
  }
  if (id === 'armor-strip') {
    return `每次近战命中永久削减目标近/远护甲各 1 点（最低 0，持续至目标阵亡）；本场单名敌军最高被剥除 ${fmtInt(tel?.maxArmorStrippedBySelf ?? 0)} 点护甲。`;
  }
  if (id === 'kill-scaling') {
    const peak = fmtInt(tel?.maxKillStacks ?? 0);
    if (unit.id === 1949 || unit.id === 1951) {
      return `每击杀 1 名敌方军事单位 +1 攻击、+10 生命上限（上限 4 层）；本场单兵最高叠至 +${peak} 层（累计触发 ${fmtInt(tel?.totalKillStacksGained ?? 0)} 次）。`;
    }
    return `每击杀 1 名敌方军事单位 +1 攻击（上限 +4）；本场单兵最高叠至 +${peak} 攻击。`;
  }
  if (id === 'secondary-projectile') {
    const extra = Math.max(1, (unit.totalProjectiles ?? 1) - 1 + (m.techId || !unit.hasSecondaryProjectile ? (unit.totalProjectiles && unit.totalProjectiles > 1 ? 0 : 1) : 0));
    const dmg = fmtInt(tel?.secondaryDamage ?? 0);
    if (unit.id === 1001 || unit.id === 1003) {
      return `每轮主弹外额外散射 ${extra} 枚全伤弹丸并在 2D 空间独立判定命中；本场散射副弹丸累计造成 ${dmg} 点伤害。`;
    }
    return `每轮主弹后额外发射 ${extra} 枚独立副弹丸并在 2D 空间独立判定命中与护甲；本场副弹丸累计造成 ${dmg} 点伤害。`;
  }
  if (id === 'dodge-shield') {
    const maxC = fmtInt(unit.maxCharge ?? 0);
    const dur = unit.rechargeDuration ?? (unit.maxCharge && unit.rechargeRate ? unit.maxCharge / unit.rechargeRate : 0);
    return `满盾 ${maxC} 层直接吸收远程弹道并按 ${fmtSec(dur)} 秒回充；本场累计拦截 ${fmtInt(tel?.shieldBlocks ?? 0)} 支远程弹道。`;
  }
  if (id === 'hussite-cover') {
    return `敌方远程弹道穿过战车几何投影时，为身后友军减免 50% 伤害；本场累计为后排减免 ${fmtInt(tel?.hussiteMitigated ?? 0)} 点远程伤害。`;
  }
  return m.detail;
}

function renderCoexistingMechanism(m: UnmodeledMechanism, key: string) {
  if (m.kind === 'multi-projectile') {
    return (
      <p key={key} className="pk-unm-desc ds-text2-xs">
        <strong>额外弹丸未计入：</strong>
        额外弹丸造成的伤害未计入{m.techId ? `（${m.pill}）` : ''}；因此上面的上限只指主弹对单个目标。
      </p>
    );
  }
  if (m.kind === 'splash') {
    return (
      <p key={key} className="pk-unm-desc ds-text2-xs">
        <strong>波及伤害未计入：</strong>
        落点周围受波及的伤害未计入{m.techId ? `（${m.pill}）` : ''}；因此上面的上限只指主弹对单个目标。
      </p>
    );
  }
  return (
    <p key={key} className="pk-unm-desc ds-text2-xs">
      <strong>{m.pill}：</strong>
      <NumWrappedText text={m.detail} />
    </p>
  );
}

export function DuelUnmodeledNotes({
  entries,
  vgSides,
  group = false,
  usesContact,
  mixed = false,
  engineKind,
  activeSim2dMechs,
  specialTelemetry,
  fallbackLimit = SIM2D_MAX_PER_SIDE,
  fallbackReason,
}: {
  entries: readonly DuelUnmodeledNoteEntry[];
  vgSides: readonly VgSide[];
  group?: boolean;
  usesContact?: boolean;
  mixed?: boolean;
  engineKind?: DuelEngineKind;
  activeSim2dMechs?: ReadonlySet<Sim2dSpecialMechId>;
  specialTelemetry?: Sim2dSpecialTelemetry;
  fallbackLimit?: number;
  fallbackReason?: Sim2dFallbackNotice['reason'];
}) {
  const allItems = collectDuelUnmodeled(entries, {
    omitModeledMeleeTrample: true,
    omitModeledRangedSplash: true,
    omitModeledPassThrough: true,
  });
  const engineMode = engineKind === 'sim2d' ? 'sim2d' : engineKind === 'analytic-fallback' ? 'analytic' : 'static';
  const { modeled, unmodeled: items, hasRecoverable } = partitionDuelSpecialMechanisms(allItems, {
    engineMode,
    activeSim2dMechs,
  });

  const assumeHitKeys = new Set(entries.filter((e) => e.assumeHit).map((e) => `${e.side}:${e.unit.id}`));
  const coveredKeys = new Set(allItems.map((item) => `${item.side}:${item.unit.id}`));
  const standaloneAssumeHit: DuelUnmodeledNoteEntry[] = [];
  const seenStandalone = new Set<string>();
  for (const entry of entries) {
    const key = `${entry.side}:${entry.unit.id}`;
    if (!entry.assumeHit || coveredKeys.has(key) || seenStandalone.has(key)) continue;
    seenStandalone.add(key);
    standaloneAssumeHit.push(entry);
  }

  const effectiveContact = usesContact ?? group;
  const vg = prepareVgDisplay(vgSides, { group, usesContact: effectiveContact });

  if (!modeled.length && !items.length && !standaloneAssumeHit.length && !vg.hasContent) return null;

  const modeledCard = modeled.length > 0 && (
    <aside className="pk-modeled ds-subcard" data-t="pk-modeled-card" role="region" aria-label="本场已计入特色机制">
      <div className="pk-unm-head ds-row">
        <Icon name="sparkles" className="ic pk-mod-ic" />
        <div className="pk-unm-head-copy ds-flex-1">
          <div className="pk-mod-title-row ds-row-wrap">
            <h3 className="pk-unm-title">本场已计入特色机制</h3>
            <span className="pk-mod-badge ds-pill">2D 引擎实算</span>
          </div>
          <p className="pk-unm-sub ds-muted-sm">以下特色战斗机制已在 2D 逐单位仿真中按固定数据实算生效，不再列为未建模警告：</p>
        </div>
      </div>
      <div className="pk-unm-list ds-stack-md">
        {modeled.map((item) => {
          const civZh = civByEn(item.civ)?.zh ?? item.civ;
          const sideTel = specialTelemetry?.[item.side];
          return (
            <div key={`${item.side}-${item.unit.id}`} className="pk-unm-item ds-surface">
              <div className="pk-unm-row ds-row-wrap">
                <span className={`ds-pill pk-unm-side is-${item.side}`}>{item.badge}</span>
                <span className="pk-unm-unit ds-inline-sm">
                  <UnitIcon u={item.unit} />
                  <span>
                    {civZh} · {item.unit.zh}
                  </span>
                </span>
                <span className="pk-unm-pills ds-inline-wrap">
                  {item.mechanisms.map((m, i) => (
                    <span
                      key={`${m.kind}-${m.techId ?? 'base'}-${i}`}
                      className="pk-mod-pill ds-pill"
                      data-t="pk-modeled-item"
                      data-side={item.side}
                      data-unit={item.unit.id}
                      data-mech={m.sim2dMechId}
                    >
                      <Icon name="check" className="ic" />
                      {modeledPillLabel(m, item.unit)}
                    </span>
                  ))}
                </span>
              </div>
              {item.mechanisms.map((m, i) => (
                <p key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-desc ds-text2-xs">
                  {item.mechanisms.length > 1 && <strong>{modeledPillLabel(m, item.unit)}：</strong>}
                  <NumWrappedText text={modeledDetailText(m, item.unit, sideTel)} />
                </p>
              ))}
            </div>
          );
        })}
      </div>
    </aside>
  );

  const assumeHitCallout = standaloneAssumeHit.length > 0 && (
    <aside className="pk-callout is-info ds-subcard" data-t="pk-assume-hit" role="region" aria-label="按每击命中估算说明">
      {standaloneAssumeHit.map((entry) => (
        <p key={`${entry.side}-${entry.unit.id}`} className="pk-callout-title ds-title-sm">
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
            <p className="pk-unm-sub ds-muted-sm">
              <NumWrappedText text={subtitle} />
            </p>
          </div>
        </div>
        <div className="pk-unm-list ds-stack-md">
          {items.map((item) => {
            const civZh = civByEn(item.civ)?.zh ?? item.civ;
            const hasAssumeHit = assumeHitKeys.has(`${item.side}:${item.unit.id}`);
            return (
              <div key={`${item.side}-${item.unit.id}`} className="pk-unm-item ds-surface" data-t="pk-unmodeled-item" data-side={item.side} data-unit={item.unit.id}>
                <div className="pk-unm-row ds-row-wrap">
                  <span className={`ds-pill pk-unm-side is-${item.side}`}>{item.badge}</span>
                  <span className="pk-unm-unit ds-inline-sm">
                    <UnitIcon u={item.unit} />
                    <span>
                      {civZh} · {item.unit.zh}
                    </span>
                  </span>
                  <span className="pk-unm-pills ds-inline-wrap">
                    {item.mechanisms.map((m, i) => (
                      <span key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-pill-wrap ds-inline-sm">
                        <span className="pk-unm-pill ds-pill ds-tone-warn" data-kind={m.kind}>
                          {m.pill}
                        </span>
                        {hasRecoverable && m.sim2dMechId && (
                          <span className="pk-unm-rec-badge ds-pill" data-t="pk-unmodeled-recoverable-badge">
                            2D 可实算 · 降级未计入
                          </span>
                        )}
                      </span>
                    ))}
                  </span>
                </div>
                {hasAssumeHit ? (
                  <>
                    <p className="pk-unm-desc ds-text2-xs" data-t="pk-assume-hit-inline">
                      <strong>主弹 · 按每击命中估算：</strong>
                      目录准确度 <span className="num nw">0%</span> 不表示打不中。本场把每次主弹都算作命中主目标，这是主弹对单个目标的输出上限。
                    </p>
                    {item.mechanisms.map((m, i) => renderCoexistingMechanism(m, `${m.kind}-${m.techId ?? 'base'}-${i}`))}
                  </>
                ) : item.mechanisms.length === 1 ? (
                  <p className="pk-unm-desc ds-text2-xs">
                    <NumWrappedText text={item.mechanisms[0]!.detail} />
                  </p>
                ) : (
                  item.mechanisms.map((m, i) => (
                    <p key={`${m.kind}-${m.techId ?? 'base'}-${i}`} className="pk-unm-desc ds-text2-xs">
                      <strong>{m.pill}：</strong>
                      <NumWrappedText text={m.detail} />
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
