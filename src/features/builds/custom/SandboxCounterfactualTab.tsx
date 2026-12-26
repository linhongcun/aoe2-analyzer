/**
 * 沙盘第 4 主 Tab「反事实对照」懒加载容器（issue 2620）。
 * 适用项置顶（可算先于已知不可算，同组固定 林线 -> 落堡 -> 转次金），未适用收至末尾原生折叠。
 */
import type { ReactNode } from 'react';
import { formatHarassmentClock } from '../../../domain/buildHarassment';
import type { BuildTimeline } from '../../../domain/buildSim';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import type { CounterfactualApplicability, CounterfactualKind } from '../../../domain/sandboxCounterfactualMeta';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';
import type { PlannerContext } from './plannerAdapter';
import { SandboxCounterfactualArenaCard } from './SandboxCounterfactualArenaCard';
import { SandboxCounterfactualHarassCard } from './SandboxCounterfactualHarassCard';
import { SandboxCounterfactualWoodlineCard } from './SandboxCounterfactualWoodlineCard';
import type { CounterfactualSlots } from './useCounterfactualTask';

export type ConfigRevealSection = 'horizon' | 'map' | 'buildings' | 'market' | 'harassment';

export interface SandboxCounterfactualTabProps {
  readonly draft: CustomBuildDraft;
  readonly result: CustomBuildPlanResult;
  readonly timeline: BuildTimeline;
  readonly ctx: PlannerContext;
  readonly applicability: CounterfactualApplicability;
  readonly slots: CounterfactualSlots;
  readonly blocked: boolean;
  readonly isDirty: boolean;
  readonly isSolving: boolean;
  readonly onRunTask: <T>(kind: CounterfactualKind, runner: () => Promise<T> | T, announce: (data: T) => string) => void;
  readonly onApplyArenaBuyStone?: () => void;
  readonly onApplyGoldRelocateStrategy?: (strategy: 'build_camp' | 'walk_tc') => void;
  readonly onRevealConfigSection?: (section: ConfigRevealSection) => void;
  readonly onRegenerate?: () => void;
  readonly onEdit?: () => void;
}

function describeOtherHarassment(draft: CustomBuildDraft, targetInputIndex: number): string | null {
  const other = draft.harassmentEvents.find((_, idx) => idx !== targetInputIndex);
  if (!other) return null;
  if (other.type === 'raid_shelter') {
    const taskName =
      other.task === 'wood' ? '伐木受扰' : other.task === 'gold' ? '采金受扰' : other.task === 'stone' ? '采石受扰' : other.task === 'berries' ? '采果受扰' : '农田受扰';
    return `${formatHarassmentClock(other.atSec)} ${taskName}`;
  }
  return `${formatHarassmentClock(other.atSec)} 转次金`;
}

function arenaMissingSection(draft: CustomBuildDraft): ConfigRevealSection {
  if (draft.mapId !== 'arena') return 'map';
  if (!draft.buildings.some((b) => b.buildingId === 82 && b.count >= 1)) return 'buildings';
  return 'market';
}

function ConditionGuideCard({
  title,
  hint,
  section,
  onReveal,
}: {
  readonly title: string;
  readonly hint: string;
  readonly section: ConfigRevealSection;
  readonly onReveal?: (section: ConfigRevealSection) => void;
}) {
  return (
    <div className="sbx-cf-cond-card" data-testid={`sbx-cf-cond-${section}`}>
      <div>
        <strong>{title}</strong>
        <p>{hint}</p>
      </div>
      {onReveal && (
        <button
          type="button"
          className="sbx-compare-btn"
          aria-label={`去修改配置，${title}`}
          data-testid={`sbx-cf-goto-${section}`}
          onClick={() => onReveal(section)}
        >
          去修改配置
        </button>
      )}
    </div>
  );
}

export default function SandboxCounterfactualTab({
  draft,
  result,
  timeline,
  ctx,
  applicability,
  slots,
  blocked,
  isDirty,
  isSolving,
  onRunTask,
  onApplyArenaBuyStone,
  onApplyGoldRelocateStrategy,
  onRevealConfigSection,
  onRegenerate,
  onEdit,
}: SandboxCounterfactualTabProps) {
  const targetCastleCount = draft.buildings.find((b) => b.buildingId === 82)?.count ?? 1;
  const runWoodline = () => {
    onRunTask(
      'woodline',
      async () => {
        const mod = await import('../../../domain/sandboxCounterfactual');
        return mod.runWoodlineCounterfactual({ ctx, result, timeline });
      },
      (out) => (out.status === 'computed' ? '林线收益核算完成。' : '已完成林线状态核对。'),
    );
  };
  const runArena = () => {
    onRunTask(
      'arena_castle',
      async () => {
        const mod = await import('../../../domain/sandboxCounterfactual');
        return mod.runArenaBuyStoneCompare({ ctx, result, timeline, openingConfig: draft.opening });
      },
      (out) => (out.verdict === 'buy2_faster' ? '买石更早落堡。' : out.verdict === 'mine_faster' ? '纯挖石更早落堡。' : '已完成落堡时间对比。'),
    );
  };
  const runHarass = () => {
    const rec = applicability.goldRelocateReceipt;
    if (!rec) return;
    onRunTask(
      'harassment_gold',
      async () => {
        const mod = await import('../../../domain/sandboxCounterfactual');
        return mod.runHarassmentGoldCompare({ ctx, result, timeline, receipt: rec });
      },
      (out) => (out.status === 'ok' ? '已完成转次金交金方式对比。' : '已完成转次金核对。'),
    );
  };

  const renderCard = (kind: CounterfactualKind): ReactNode => {
    if (kind === 'woodline') {
      return (
        <SandboxCounterfactualWoodlineCard
          key="woodline"
          ctx={ctx}
          result={result}
          timeline={timeline}
          slot={slots.woodline}
          blocked={blocked}
          knownNonComputable={applicability.woodlineKnownNonComputable}
          onRun={runWoodline}
        />
      );
    }
    if (kind === 'arena_castle') {
      return (
        <SandboxCounterfactualArenaCard
          key="arena_castle"
          targetCastleCount={targetCastleCount}
          slot={slots.arena_castle}
          blocked={blocked}
          onRun={runArena}
          onApplyBuyStone={onApplyArenaBuyStone}
          onReturnConfig={onEdit}
        />
      );
    }
    const rec = applicability.goldRelocateReceipt;
    if (!rec) return null;
    return (
      <SandboxCounterfactualHarassCard
        key="harassment_gold"
        receipt={rec}
        preservedOtherLabelZh={describeOtherHarassment(draft, rec.inputIndex)}
        slot={slots.harassment_gold}
        blocked={blocked}
        onRun={runHarass}
        onApplyStrategy={onApplyGoldRelocateStrategy}
        onReturnConfig={() => onRevealConfigSection?.('harassment')}
      />
    );
  };

  const applicableItems: { kind: CounterfactualKind; knownNonComp: boolean }[] = [];
  if (applicability.woodline) applicableItems.push({ kind: 'woodline', knownNonComp: applicability.woodlineKnownNonComputable });
  if (applicability.arenaCastle) applicableItems.push({ kind: 'arena_castle', knownNonComp: false });
  if (applicability.harassmentGold) applicableItems.push({ kind: 'harassment_gold', knownNonComp: applicability.harassmentKnownNonComputable });

  const orderRank: Record<CounterfactualKind, number> = { woodline: 0, arena_castle: 1, harassment_gold: 2 };
  applicableItems.sort((a, b) => Number(a.knownNonComp) - Number(b.knownNonComp) || orderRank[a.kind] - orderRank[b.kind]);

  const missingConditions: { key: string; title: string; hint: string; section: ConfigRevealSection }[] = [];
  if (!applicability.woodline) {
    missingConditions.push({ key: 'woodline', title: '林线退后与营地动作', hint: '在高级设置中延长推演观察终点。', section: 'horizon' });
  }
  if (!applicability.arenaCastle) {
    missingConditions.push({ key: 'arena_castle', title: '竞技场落堡', hint: '选择竞技场，目标含城堡，市场策略选「不用市场」。', section: arenaMissingSection(draft) });
  }
  if (!applicability.harassmentGold) {
    missingConditions.push({ key: 'harassment_gold', title: '转次金交金方式', hint: '在外部骚扰中选择「12:00 转次金补营」或「12:00 转次金回 TC」。', section: 'harassment' });
  }

  return (
    <div className="sbx-cf-panel" data-testid="sbx-cf-panel">
      {isDirty && (
        <div className="sbx-cf-stale" role="status" data-testid="sbx-cf-stale">
          <Icon name="clock" />
          <div className="sbx-cf-stale-copy">
            <strong>条件已变更，旧结果已过期。</strong>
            <span>重新生成方案后才能核算和切用。</span>
          </div>
          <div className="sbx-compare-actions">
            {onRegenerate && (
              <button type="button" className="sbx-compare-btn is-primary" disabled={isSolving} onClick={onRegenerate}>
                {isSolving ? '正在重新生成方案…' : '重新生成方案'}
              </button>
            )}
            {onEdit && (
              <button type="button" className="sbx-compare-btn" onClick={onEdit}>
                修改配置
              </button>
            )}
          </div>
        </div>
      )}

      {applicability.applicableCount === 0 ? (
        <section className="sbx-cf-empty" data-testid="sbx-cf-empty">
          <div className="sbx-cf-empty-head">
            <h4>当前方案暂无适用的对照</h4>
            <p>按下面的条件修改配置，重新生成方案后再来对照。</p>
          </div>
          <div className="sbx-cf-cond-grid">
            {missingConditions.map((c) => (
              <ConditionGuideCard key={c.key} title={c.title} hint={c.hint} section={c.section} onReveal={onRevealConfigSection} />
            ))}
          </div>
        </section>
      ) : (
        <>
          <div className="sbx-cf-list">{applicableItems.map((item) => renderCard(item.kind))}</div>
          {missingConditions.length > 0 && (
            <details className="ds-disclosure sbx-cf-more" data-testid="sbx-cf-more-conditions">
              <summary>
                <span>其余反事实条件</span>
                <Icon name="chevron-down" className="ic sbx-fold-chevron" />
              </summary>
              <div className="sbx-cf-cond-grid">
                {missingConditions.map((c) => (
                  <ConditionGuideCard key={c.key} title={c.title} hint={c.hint} section={c.section} onReveal={onRevealConfigSection} />
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
