/** DE 188329 team trade mechanics reference table (issue 2643). */
import type { Core } from '../data/core';
import { civStatus } from './civStatus';
import type { Civ, Trees } from './types';

export type TradeMechanicKind = 'team-bonus' | 'unique-tech' | 'unique-building' | 'common-tech';

export interface TradeMechanicRow {
  readonly id: string;
  readonly kind: TradeMechanicKind;
  readonly kindLabel: string;
  readonly title: string;
  readonly ownersLabel: string;
  readonly ageLabel: string;
  readonly costLabel: string;
  readonly effectText: string;
  readonly availabilityNote: string;
  readonly caveat: string | null;
  readonly href: string;
}

const AGE_LABELS: Readonly<Record<number, string>> = Object.freeze({ 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' });

function fmtCost(cost: Readonly<Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>>): string {
  const parts: string[] = [];
  if (cost.Food) parts.push(`${cost.Food} 食`);
  if (cost.Wood) parts.push(`${cost.Wood} 木`);
  if (cost.Gold) parts.push(`${cost.Gold} 金`);
  if (cost.Stone) parts.push(`${cost.Stone} 石`);
  return parts.length ? parts.join(' / ') : '无';
}

function ownerLabel(civList: readonly Civ[], ens: readonly string[]): string {
  const byEn = new Map(civList.map((c) => [c.en, c.zh]));
  return ens.map((en) => byEn.get(en) ?? en).join('、');
}

export function buildTeamTradeMechanics(civList: readonly Civ[], core: Core, trees: Trees | null): readonly TradeMechanicRow[] {
  const rows: TradeMechanicRow[] = [];

  for (const en of ['Spanish', 'Bengalis', 'Bohemians'] as const) {
    const civ = civList.find((c) => c.en === en);
    if (!civ) continue;
    rows.push({
      id: `tb-${en.toLowerCase()}`,
      kind: 'team-bonus',
      kindLabel: '团队加成',
      title: `${civ.zh}团队加成`,
      ownersLabel: civ.zh,
      ageLabel: '全程生效',
      costLabel: '自带',
      effectText: civ.tb,
      availabilityNote: en === 'Bohemians' ? '单挑市场买卖同样提速' : '仅对己方与盟友贸易单位生效',
      caveat: null,
      href: `/civ/${civ.en}/bonus/team`,
    });
  }

  const gtr = core.techById[506];
  if (gtr) {
    rows.push({
      id: 'tech-506',
      kind: 'unique-tech',
      kindLabel: '独特科技',
      title: gtr.zh,
      ownersLabel: ownerLabel(civList, gtr.civs),
      ageLabel: `${AGE_LABELS[gtr.age] ?? ''}时代`,
      costLabel: fmtCost(gtr.cost),
      effectText: gtr.desc,
      availabilityNote: `研究 ${gtr.rt} 秒`,
      caveat: '所有黄金收入速度含贸易金，不能据此断言每趟载金增加。',
      href: '/tech/506',
    });
  }

  const caravanserai = core.buildingById[1754];
  if (caravanserai) {
    rows.push({
      id: 'bldg-1754',
      kind: 'unique-building',
      kindLabel: '独特建筑',
      title: caravanserai.zh,
      ownersLabel: ownerLabel(civList, caravanserai.civs),
      ageLabel: `${AGE_LABELS[caravanserai.age] ?? ''}时代`,
      costLabel: fmtCost(caravanserai.cost),
      effectText: `生命 ${caravanserai.hp}；对 8 格范围内贸易车提供治疗并提升速度。`,
      availabilityNote: `建造 ${caravanserai.bt} 秒`,
      caveat: '归属以建筑目录为准；不估算光环带来的额外产金。',
      href: '/building/1754',
    });
  }

  const silkRoad = core.techById[499];
  if (silkRoad) {
    rows.push({
      id: 'tech-499',
      kind: 'unique-tech',
      kindLabel: '独特科技',
      title: silkRoad.zh,
      ownersLabel: ownerLabel(civList, silkRoad.civs),
      ageLabel: `${AGE_LABELS[silkRoad.age] ?? ''}时代`,
      costLabel: fmtCost(silkRoad.cost),
      effectText: silkRoad.desc,
      availabilityNote: `研究 ${silkRoad.rt} 秒`,
      caveat: '仅降低本方贸易车与贸易船造价，不改变盟友造价。',
      href: '/tech/499',
    });
  }

  const caravan = core.techById[48];
  if (caravan) {
    let availabilityNote = '可研究文明暂未核实';
    if (trees) {
      const ok = civList.filter((c) => civStatus(trees, c.en)['t48'] === 1);
      const missing = civList.filter((c) => civStatus(trees, c.en)['t48'] !== 1).map((c) => c.zh);
      const hasVarangians = ok.some((c) => c.en === 'Varangians');
      availabilityNote = missing.length === 0
        ? `${ok.length}/${civList.length} 国可研究${hasVarangians ? '（含瓦兰吉人）' : ''}`
        : `${ok.length}/${civList.length} 国可研究（缺：${missing.join('、')}）`;
    }
    rows.push({
      id: 'tech-48',
      kind: 'common-tech',
      kindLabel: '通用科技',
      title: caravan.zh,
      ownersLabel: '市场通用',
      ageLabel: `${AGE_LABELS[caravan.age] ?? ''}时代`,
      costLabel: fmtCost(caravan.cost),
      effectText: caravan.desc,
      availabilityNote,
      caveat: '瓦兰吉人文明加成（Tech 1490，前置篷车 48，仅自身生效）使篷车效果 +50%，对贸易车（128）与贸易船（17）叠乘 ×1.0835 移动速度与工作速率，总提速 +30.02%（约 +30%，与科技模拟器实算一致）。',
      href: '/tech/48',
    });
  }

  return rows;
}
