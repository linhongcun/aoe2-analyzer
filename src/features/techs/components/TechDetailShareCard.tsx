/** 科技详情页尾动态资料分享卡：复用 ShareImage 统一绘图、失效与复制回执契约，保持 .page-share 挂载点。 */
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import type { TechEffectEntry } from '../../../domain/techDetailView';
import type { Cost, Tech } from '../../../domain/types';
import ShareImage from '../../../shared/ui/ShareImage';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { TechInlineSimResult } from '../logic/techInlineSimEngine';
import { buildTechHeroHighlight, SPIES_TECH_ID } from '../logic/techDetailSummary';

export interface TechDetailShareCardProps {
  readonly tech: Tech;
  readonly entries: readonly TechEffectEntry[];
  readonly validCivCount: number;
  readonly totalCivCount: number;
  readonly hasQueryError: boolean;
  readonly cleanShareSearch: string;
  readonly simResult: TechInlineSimResult | null;
}

function compactCost(cost: Cost): string {
  const parts: string[] = [];
  for (const r of ARMY_RES) {
    const v = cost[r];
    if (v !== undefined && v > 0) parts.push(`${v}${RES_ZH[r]?.[0] ?? r}`);
  }
  return parts.length ? parts.join(' ') : '0 资源';
}

export function TechDetailShareCard({ tech, entries, validCivCount, totalCivCount, hasQueryError, cleanShareSearch, simResult }: TechDetailShareCardProps) {
  const icon = `img/techs/${tech.pic}.webp`;
  const patch = DATA_SOURCES.patch?.build ?? '';

  if (!hasQueryError && simResult && simResult.kind === 'ready' && simResult.rows.length > 0) {
    const first = simResult.rows[0]!;
    const ageLabel = AGE_ZH[simResult.simAge] ?? `第 ${simResult.simAge} 时代`;
    const costVal = simResult.researchSummary.allFree
      ? '免费'
      : simResult.researchSummary.state === 'unverified-only'
        ? '费用未核实'
        : compactCost(simResult.researchSummary.cost);
    const title = `${tech.zh}（${simResult.civZh} · ${ageLabel} · ${simResult.targetName}）`;
    const stats: [string, string | number][] = [
      [first.label, `${first.beforeText} → ${first.afterText}`],
      ['本项费用', costVal],
      ['目录秒数', `${simResult.totalTime} 秒`],
    ];
    const prereqPart = simResult.prereqNames.length > 0 ? ` · 前置：${simResult.prereqNames.join('、')}` : '';
    const note = `科技近似试算 · ${simResult.civZh} · ${ageLabel} · ${simResult.targetName} · 变化 ${first.deltaText}${first.pctText ? `（${first.pctText}）` : ''}${prereqPart}`;
    const footerNote = `数据版本 DE ${patch} · 科技近似试算 · 模拟结果仅作参考`;

    return (
      <div className="page-share td-share-wrap" data-t="tech-share-card" data-share-mode="sim">
        <ShareImage title={title} stats={stats} icon={icon} note={note} footerNote={footerNote} copyLabel="复制页面链接" searchOverride={cleanShareSearch} />
      </div>
    );
  }

  const highlight = buildTechHeroHighlight(tech, entries, validCivCount, totalCivCount);
  const title = `${tech.zh}（${tech.en}）`;
  const costText = compactCost(tech.cost);
  const stats: [string, string | number][] = [
    [tech.id === SPIES_TECH_ID ? '目录单价' : '目录费用', costText],
    ['目录秒数', `${tech.rt} 秒`],
    [highlight.label, highlight.value],
  ];
  const note = tech.id === SPIES_TECH_ID ? '科技基础资料 · 目录单价 · 未计文明折扣 · 按模式计费' : '科技基础资料 · 目录费用 · 未计文明折扣';
  const footerNote = `数据版本 DE ${patch} · 科技基础资料 · 模拟结果仅作参考`;

  return (
    <div className="page-share td-share-wrap" data-t="tech-share-card" data-share-mode="catalog">
      <ShareImage title={title} stats={stats} icon={icon} note={note} footerNote={footerNote} copyLabel="复制页面链接" searchOverride={cleanShareSearch} />
    </div>
  );
}
