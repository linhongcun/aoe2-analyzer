/** 将内容 JSON 的 evidenceRef 实时解析为对象、适用时代与实值效果披露（issue 2644 P2）。 */
import { civByEn, type Core } from '../data';
import type { StrategyCivHighlight } from '../data/mapStrategies';
import { AGE_ZH } from './ratings';
import { hasLitTreeNode, militaryTechAge } from './availabilityAge';
import { DAT } from './datEffects';
import type { RelicIncomeData } from './relicIncome';
import { quoteSimTechPrice } from './simResearchCost';
import { makeSimContext, simulate } from './simulator';
import type { StrategyAge } from './strategyRoute';
import type { Cost, Trees } from './types';
import { isUnitCostAttribute, unitCost } from './unitCost';

export interface ResolvedEvidenceDetail {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated' | 'reference-only' | 'unverified';
  readonly uncalculatedReason?: string;
}

const RES_ZH_SHORT: Readonly<Record<'Food' | 'Wood' | 'Gold' | 'Stone', string>> = {
  Food: '食',
  Wood: '木',
  Gold: '金',
  Stone: '石',
};

function fmtCost(cost: Cost | null | undefined): string {
  if (!cost) return '费用待核实';
  const parts = (['Food', 'Wood', 'Gold', 'Stone'] as const)
    .filter((k) => (cost[k] ?? 0) > 0)
    .map((k) => `${Number.isInteger(cost[k]) ? cost[k] : cost[k]!.toFixed(1)} ${RES_ZH_SHORT[k]}`);
  return parts.length ? parts.join(' / ') : '免费（0）';
}

const STATIC_EFFECT_SUMMARIES: Readonly<Record<number, string>> = {
  488: '团队圣物产金 ×1.33（基础 30 升至 39.9 金/分/件）',
  783: '团队圣物额外产食 +20 食/分/件',
  736: '立陶宛第 1 件圣物：骑士系与烈堤司攻击 +1',
  737: '立陶宛第 2 件圣物：累计攻击 +2',
  738: '立陶宛第 3 件圣物：累计攻击 +3',
  739: '立陶宛第 4 件圣物：累计攻击 +4（封顶）',
  562: '大干道：本方圣物产金 +10%',
  952: '亚美尼亚首座强化教堂：赠送 1 件圣物',
  464: '无神论：敌方/中立圣物金食产量 ×0.50',
};

function carrierKey(uid: number): 'monk' | 'missionary' | 'warriorPriest' | null {
  if (uid === 125) return 'monk';
  if (uid === 775) return 'missionary';
  if (uid === 1811) return 'warriorPriest';
  return null;
}

export function resolveHighlightEvidence(
  highlight: StrategyCivHighlight,
  core: Core,
  trees: Trees,
  age: StrategyAge,
  relicData: RelicIncomeData | null,
): ResolvedEvidenceDetail {
  const ref = highlight.evidenceRef;
  const civ = highlight.civ;
  const civZh = civByEn(civ)?.zh ?? civ;
  const minAge = ref.minAge ?? 3;
  const ageLabel = AGE_ZH[minAge] ?? `时代 ${minAge}`;
  const subjects: string[] = [];
  const facts: string[] = [];

  const simCtx = makeSimContext(core.techs, trees);
  const unitEntries = (ref.unitIds ?? [])
    .map((uid) => core.unitById[uid])
    .filter((u): u is NonNullable<typeof u> => Boolean(u))
    .map((u) => ({ u, effAge: Math.min(4, Math.max(u.age, age, minAge)) as 1 | 2 | 3 | 4 }));
  const hasMixedUnitAges = new Set(unitEntries.map((e) => e.effAge)).size > 1;
  for (const { u, effAge } of unitEntries) {
    subjects.push(u.zh);
    const unitAgeNote = hasMixedUnitAges ? `（${AGE_ZH[effAge] ?? `时代 ${effAge}`}）` : '';
    const ck = carrierKey(u.id);
    const spec = ck ? relicData?.carriers?.[ck] : undefined;
    if (spec) {
      const siteId = spec.effectiveTrainingBuildingByCiv[civ] ?? (u.id === 1811 ? 1806 : 104);
      const siteZh = core.buildingById[siteId]?.zh ?? '修道院';
      facts.push(
        `${u.zh}${unitAgeNote}：空手 ${spec.emptySpeed.toFixed(2)} / 携带 ${spec.carryingSpeed.toFixed(2)} 格/秒，` +
        `${spec.hp} HP，护甲 ${spec.meleeArmor}/${spec.pierceArmor}，${siteZh}训练（${fmtCost(unitCost(u, civ, effAge, []).cost)}）`,
      );
    } else {
      const sim = simulate(simCtx, u, civ, effAge, new Set(), new Set());
      const hpText = sim.hp !== u.hp ? `${sim.hp} HP（基础 ${u.hp}）` : `${u.hp} HP`;
      const baseMa = u.ma ?? 0;
      const basePa = u.pa ?? 0;
      const armorText = sim.ma !== baseMa || sim.pa !== basePa
        ? `护甲 ${sim.ma}/${sim.pa}（基础 ${baseMa}/${basePa}）`
        : `护甲 ${baseMa}/${basePa}`;
      const cr = u.conversionResistance;
      const crText = cr ? `，抗招降 ${cr.chanceMod ?? 0}/${cr.minTimeMod ?? 0}/${cr.maxTimeMod ?? 0}` : '';
      facts.push(`${u.zh}${unitAgeNote}：${hpText}，${armorText}，${fmtCost(unitCost(u, civ, effAge, []).cost)}${crText}`);
    }
  }

  // issue 2752：建筑依据同步接入己方 team.eco 费用折扣（维京船坞 -15%、玛雅石墙/木栅栏 -50%）。
  const teamCostEco = (DAT.civs[civ]?.team?.eco ?? []).filter((e) => isUnitCostAttribute(e.a));
  const teamCostTechs = teamCostEco.length
    ? [{ id: 0, en: `${civ}-team`, zh: `${civZh}团队加成`, effects: teamCostEco }]
    : [];
  for (const bid of ref.buildingIds ?? []) {
    const b = core.buildingById[bid];
    if (!b) continue;
    subjects.push(b.zh);
    const bEffAge = Math.min(4, Math.max(b.age, age, minAge)) as 1 | 2 | 3 | 4;
    const eff = unitCost(b, civ, bEffAge, teamCostTechs).cost;
    const baseTxt = fmtCost(b.cost);
    const effTxt = fmtCost(eff);
    facts.push(
      effTxt !== baseTxt
        ? `${b.zh}：${civZh}实付 ${effTxt}（原价 ${baseTxt}），${b.hp} HP${b.rng ? `，基础射程 ${b.rng} 格` : ''}`
        : `${b.zh}：${effTxt}，${b.hp} HP${b.rng ? `，基础射程 ${b.rng} 格` : ''}`,
    );
  }

  for (const tid of ref.techIds ?? []) {
    const t = core.techById[tid];
    if (!t) continue;
    subjects.push(t.zh);
    const tAge = militaryTechAge(civ, tid, t.age);
    const tEffAge = Math.min(4, Math.max(tAge, age, minAge)) as 1 | 2 | 3 | 4;
    const tAgeZh = AGE_ZH[tAge] ?? `时代 ${tAge}`;
    const q = quoteSimTechPrice(t, civ, tEffAge);
    const costTxt = q.cost === null
      ? '费用待核实'
      : q.discounted
        ? `实付 ${fmtCost(q.cost)}（原价 ${fmtCost(q.baseCost)}）`
        : fmtCost(q.cost);
    facts.push(`${t.zh}（${tAgeZh}）：${costTxt}`);
  }

  // 缅甸修道院科技折扣实值展开（避免仅写来源名无实际数值）
  if (civ === 'Burmese' && !(ref.techIds ?? []).length) {
    const sample = [231, 252, 316].filter((id) => hasLitTreeNode(trees, 'Burmese', 't', id));
    if (sample.length) {
      const items = sample.map((id) => {
        const t = core.techById[id]!;
        const q = quoteSimTechPrice(t, 'Burmese', age);
        return `${t.zh} ${fmtCost(q.cost)}（原 ${fmtCost(q.baseCost)}）`;
      });
      facts.push(`缅甸修道院科技实付：${items.join('；')}`);
    }
  }

  for (const eid of ref.effectIds ?? []) {
    const allCarriers = relicData?.carriers ? Object.values(relicData.carriers) : [];
    const hit = allCarriers.flatMap((c) => c.carryingSpeedEffects).find((e) => e.effectId === eid);
    if (hit) {
      if (eid === 566) {
        facts.push(`移速效应 ×${hit.displayMultiplier.toFixed(2)}（僧侣基础 0.70 格/秒，实际空手和携带均为 0.84 格/秒，无法研究狂热）`);
      } else {
        const targetLabel = hit.targetUnitId >= 0
          ? (core.unitById[hit.targetUnitId]?.zh ?? '指定单位')
          : '修道院单位';
        facts.push(`移速效应 ×${hit.displayMultiplier.toFixed(2)}（作用于${targetLabel}）`);
      }
    } else if (STATIC_EFFECT_SUMMARIES[eid]) {
      facts.push(STATIC_EFFECT_SUMMARIES[eid]!);
    }
  }

  return {
    id: `${highlight.column}:${civ}`,
    subject: subjects.length ? [...new Set(subjects)].join('、') : `${civZh}文明机制`,
    condition: `适用时代：${ageLabel}起 · ${highlight.condition}`,
    dataBasis: facts.length ? facts.join('；') : `${ref.sourceLabel}（无额外单体数值）`,
    version: 'DE Update 188329',
    sourceLabel: ref.sourceLabel,
    participates: highlight.participates,
    ...(highlight.uncalculatedReason ? { uncalculatedReason: highlight.uncalculatedReason } : {}),
  };
}
