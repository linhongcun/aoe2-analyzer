import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { ARMY_COST_USAGE } from '../../src/data/armyCostUsage';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { civs, loadCore, loadTrees } from '../../src/data/index';
import { ARMY_RES, armyResearchChoices, emptyArmyCost, evaluateArmyCost, researchKey } from '../../src/domain/armyCost';
import { bonusLevel, bonusUsage, showEcoSourceTag, USAGE_TOOL_ZH } from '../../src/domain/bonusUsage';
import { allCivBonuses, type CivBonusEnt } from '../../src/domain/civBonus';
import { productionUnits, PRODUCTION_UNLOCK_TECH_IDS, type ProductionContext } from '../../src/domain/production';
import { PRODUCTION_MODE_LABELS } from '../../src/domain/productionMode';
import BonusBody, { BonusBodyContent } from '../../src/shared/ui/BonusBody';
import { buildArmyCostUsage, formatArmyCostUsageJson } from '../../scripts/army_cost_usage_lib';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import { validateDocument } from '../../scripts/content-schema.mjs';

const ALL = allCivBonuses(civs);
const byId = (id: string): CivBonusEnt => {
  const found = ALL.find((b) => b.id === id);
  if (!found) throw new Error(`Missing bonus ${id}`);
  return found;
};

let ctx: ProductionContext;
beforeAll(async () => {
  await loadCore();
  ctx = { core: CORE, trees: await loadTrees() };
});

const EXPECTED_HALF_TIDS: Readonly<Record<string, readonly number[]>> = {
  'Koreans-2': [211, 212, 219],
  'Burmese-3': [45, 46, 230, 231, 233, 252, 316, 319, 438],
  'Italians-2': [34, 35, 47, 93, 373, 374, 375, 376, 905, 907, 908, 909],
  'Jurchens-3': [239, 321, 377, 980],
  'Turks-2': [47, 376],
  'Burgundians-0': [48, 213, 249],
  'Vietnamese-1': [213, 249],
  'Muisca-4': [48],
  'Chinese-1': [
    22, 34, 35, 39, 45, 46, 47, 48, 52, 67, 68, 74, 75, 76, 77, 80, 81, 82, 93, 96, 98, 100, 197, 199, 200, 201, 207, 209, 211, 212, 213, 215, 217, 219, 222,
    230, 231, 233, 237, 239, 244, 249, 252, 254, 255, 264, 319, 321, 362, 373, 374, 375, 429, 435, 437, 438, 602, 905, 908, 909, 980, 982,
  ],
};

const EXPECTED_NOTES: Readonly<Record<string, string>> = {
  'Koreans-2': '已计入：射手护甲 3 项按免费计算；警戒箭塔、大型箭塔、炮塔是建筑科技，不在阵容新增费用内',
  'Burmese-3': '已计入：修道院科技按折后价计算；草药不在阵容新增费用内',
  'Italians-2': '已计入：与阵容相关的码头、大学科技按折后价计算；建筑、防御、渔船经济科技和燃烧弹不在阵容新增费用内',
  'Jurchens-3': '已计入：攻城升级木材 -75%；防御工事升级和研究速度 +100% 不在阵容新增费用内',
  'Turks-2': '已计入：化学免费，精锐炮舰升级 -50%；炮塔是建筑科技，不在阵容新增费用内',
  'Burgundians-0':
    '已计入：阵容含村民时计入独轮推车、手推车食物 -40%，含贸易车或贸易船时计入篷车食物 -40%（空阵容保留对应研究时同样折价）；其余经济科技和提前一个时代不在阵容新增费用内',
  'Vietnamese-1': '已计入（阵容含村民，或空阵容保留该研究时）：独轮推车、手推车免木材；其余经济科技和研究速度 +100% 不在阵容新增费用内',
  'Muisca-4': '已计入（阵容含贸易车或贸易船，或空阵容保留该研究时）：篷车免费；行会不在阵容新增费用内',
  'Chinese-1': '已计入：研究费用按方案所选时代 -5/10/15%（封建/城堡/帝王）；升时代科技不在阵容新增费用内',
  'Bulgarians-0': '已计入：3 项研究按免费计算',
  'Ethiopians-2': '已计入：1 项研究按免费计算',
  'Magyars-2': '已计入：3 项研究按免费计算',
  'Malay-1': '已计入：3 项研究按免费计算',
  'Slavs-1': '已计入：2 项研究按免费计算',
  'Tatars-3': '已计入：2 项研究按免费计算',
  'Turks-1': '已计入：2 项研究按免费计算',
  'Wu-3': '已计入：2 项研究按免费计算',
  'Vikings-0': '已计入（阵容含村民，或空阵容保留该研究时）：2 项研究按免费计算',
  'Bulgarians-1': '已计入：19 项研究按折后价计算',
  'Burgundians-1': '已计入：5 项研究按折后价计算',
  'Danes-2': '已计入：11 项研究按折后价计算',
  'Dravidians-3': '已计入：9 项研究按折后价计算',
  'Khitans-3': '已计入：1 项研究按折后价计算',
  'Poles-3': '已计入：3 项研究按折后价计算',
  'Shu-1': '已计入：10 项研究按折后价计算',
  'Spanish-2': '已计入：11 项研究按折后价计算',
  'Tupi-3': '已计入：10 项研究按折后价计算',
};

const NEWLY_COUNTED_20 = (
  'Bulgarians-0 Burmese-3 Danes-2 Ethiopians-2 Khitans-3 Koreans-2 Tatars-3 Tupi-3 Wu-3 ' +
  'Bulgarians-1 Burgundians-1 Dravidians-3 Italians-2 Jurchens-3 Magyars-2 Malay-1 Poles-3 Slavs-1 Spanish-2 Turks-2'
).split(' ');

function transitiveClosure(rootFiles: readonly string[]): Set<string> {
  const visited = new Set<string>();
  const queue = [...rootFiles];
  while (queue.length) {
    const rel = queue.shift()!;
    if (visited.has(rel)) continue;
    visited.add(rel);
    if (!/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(rel)) continue;
    for (const edge of parseImports(resolve(rel))) if (edge.to && !visited.has(edge.to)) queue.push(edge.to);
  }
  return visited;
}

describe('Issue 1429 全站 56 文明 bonusUsage 接入「阵容新增费用」', () => {
  it('构建期派生索引与直接实跑 56 文明 × 4 时代原始 evaluateArmyCost() 100% 独立对账（24 国 27 条）', () => {
    const built = buildArmyCostUsage(ctx, ARMY_RESEARCH);
    expect(built).toEqual(ARMY_COST_USAGE);
    expect(formatArmyCostUsageJson(built)).toBe(readFileSync('data/game/army_cost_usage.json', 'utf8'));

    const hitIds = Object.keys(ARMY_COST_USAGE.bonuses).sort();
    expect(hitIds).toEqual(Object.keys(EXPECTED_NOTES).sort());
    expect(new Set(hitIds.map((id) => id.split('-')[0]!)).size).toBe(24);

    const rawByCiv: Record<string, number[]> = {};
    for (const c of civs) {
      const tids = new Set<number>();
      for (const age of [1, 2, 3, 4]) {
        const rows = productionUnits(ctx, { civ: c.en, age, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' }));
        const shapeCfg = { ...emptyArmyCost(c.en, String(age)), rows };
        const choices = armyResearchChoices(ctx, shapeCfg, false, ARMY_RESEARCH);
        const results = [evaluateArmyCost(ctx, shapeCfg, ARMY_RESEARCH), evaluateArmyCost(ctx, { ...shapeCfg, targets: choices.map(researchKey) }, ARMY_RESEARCH)];
        for (const tid of choices) {
          const entry = results[1]!.ledger.find((e) => e.id === tid);
          if (entry?.status === 'invalid' && entry.problem === 'price') {
            results.push(evaluateArmyCost(ctx, { ...shapeCfg, targets: [researchKey(tid)] }, ARMY_RESEARCH));
          }
        }
        for (const res of results) {
          for (const e of res.ledger) {
            if (e.id === null || e.status === 'invalid' || !e.quote?.cost || !e.quote.baseCost) continue;
            if (
              ARMY_RES.every((r) => (e.quote!.cost![r] ?? 0) <= (e.quote!.baseCost![r] ?? 0) + 1e-9) &&
              ARMY_RES.some((r) => (e.quote!.cost![r] ?? 0) < (e.quote!.baseCost![r] ?? 0) - 1e-9)
            ) tids.add(e.id);
          }
        }
      }
      if (tids.size) rawByCiv[c.en] = [...tids].sort((a, b) => a - b);
    }

    const indexByCiv: Record<string, number[]> = {};
    for (const [id, entry] of Object.entries(ARMY_COST_USAGE.bonuses)) {
      const civEn = id.split('-')[0]!;
      indexByCiv[civEn] = [...new Set([...(indexByCiv[civEn] ?? []), ...entry.tids])].sort((a, b) => a - b);
      const bon = byId(id);
      if (bon.dat.some((d) => d.eco.some((e) => e.res === 85))) {
        expect(entry.tids, id).toEqual(rawByCiv[civEn]);
      } else {
        const owned = new Set(bon.dat.flatMap((d) => d.eco.filter((e) => e.tid !== undefined && e.what !== '研究时间').map((e) => e.tid!)));
        expect(entry.tids, id).toEqual((rawByCiv[civEn] ?? []).filter((tid) => owned.has(tid)));
      }
    }
    expect(rawByCiv).toEqual(indexByCiv);
    for (const b of ALL) {
      const lines = bonusUsage(b).filter((l) => l.tool === 'armyCost');
      if (Object.hasOwn(ARMY_COST_USAGE.bonuses, b.id)) {
        expect(lines, b.id).toEqual([expect.objectContaining({ tool: 'armyCost', name: PRODUCTION_MODE_LABELS.army, on: true, href: `/production?mode=army-cost&civ=${encodeURIComponent(b.civ)}` })]);
      } else expect(lines, b.id).toEqual([]);
    }
    expect(USAGE_TOOL_ZH.armyCost).toBe(PRODUCTION_MODE_LABELS.army);
  }, 60_000);

  it('自动前置、冲突回退、经济研究精确作用域与半覆盖/反例锁定', () => {
    for (const [civEn, bonusId, Wood, Gold] of [['Italians', 'Italians-2', 300, 236.25], ['Chinese', 'Chinese-1', 340, 267.75]] as const) {
      const rows = productionUnits(ctx, { civ: civEn, age: 4, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' }));
      const shapeCfg = { ...emptyArmyCost(civEn, '4'), rows };
      const choices = armyResearchChoices(ctx, shapeCfg, false, ARMY_RESEARCH);
      expect(choices).not.toContain(35);
      for (const cfg of [shapeCfg, { ...shapeCfg, targets: choices.map(researchKey) }]) {
        const e35 = evaluateArmyCost(ctx, cfg, ARMY_RESEARCH).ledger.find((e) => e.id === 35);
        expect(e35?.status).toBe('planned');
        expect(e35?.cost).toMatchObject({ Wood, Gold });
      }
      expect(ARMY_COST_USAGE.bonuses[bonusId]?.tids).toContain(35);
    }

    const bohBase = { ...emptyArmyCost('Bohemians', '4'), rows: productionUnits(ctx, { civ: 'Bohemians', age: 4, techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 }).map((u) => ({ unit: u.id, qty: '1' })) };
    const bohChoices = armyResearchChoices(ctx, bohBase, false, ARMY_RESEARCH);
    expect(evaluateArmyCost(ctx, { ...bohBase, targets: bohChoices.map(researchKey) }, ARMY_RESEARCH).ledger.find((e) => e.id === 231)).toMatchObject({ status: 'invalid', problem: 'price' });
    expect(evaluateArmyCost(ctx, { ...bohBase, targets: ['t:231'] }, ARMY_RESEARCH).ledger.find((e) => e.id === 231)).toMatchObject({ status: 'planned', cost: { Gold: 175 } });

    const burg = (rows: { unit: number; qty: string }[]) => evaluateArmyCost(ctx, { ...emptyArmyCost('Burgundians', '4'), rows, targets: ['t:48', 't:213', 't:249'] }).ledger;
    for (const id of [48, 213, 249]) expect(burg([{ unit: 38, qty: '1' }]).find((e) => e.id === id)?.status).toBe('invalid');
    const bVil = burg([{ unit: 83, qty: '1' }]);
    expect(bVil.find((e) => e.id === 213)).toMatchObject({ status: 'planned', cost: { Food: 105, Wood: 50 } });
    expect(bVil.find((e) => e.id === 249)).toMatchObject({ status: 'planned', cost: { Food: 180, Wood: 200 } });
    expect(bVil.find((e) => e.id === 48)?.status).toBe('invalid');
    for (const u of [128, 17]) {
      const bTr = burg([{ unit: u, qty: '1' }]);
      expect(bTr.find((e) => e.id === 48)).toMatchObject({ status: 'planned', cost: { Food: 120, Gold: 200 } });
      expect([bTr.find((e) => e.id === 213)?.status, bTr.find((e) => e.id === 249)?.status]).toEqual(['invalid', 'invalid']);
    }
    const bEmpty = burg([]);
    expect(bEmpty.find((e) => e.id === 48)?.status).toBe('planned');
    expect(bEmpty.find((e) => e.id === 213)?.status).toBe('planned');

    for (const tc of [
      { civ: 'Vikings', okUnits: [83], targets: ['t:213', 't:249'], status: 'free' },
      { civ: 'Vietnamese', okUnits: [83], targets: ['t:213', 't:249'], status: 'planned' },
      { civ: 'Muisca', okUnits: [128, 17], targets: ['t:48'], status: 'free' },
    ] as const) {
      for (const k of tc.targets) expect(evaluateArmyCost(ctx, { ...emptyArmyCost(tc.civ, '4'), rows: [{ unit: 4, qty: '1' }], targets: [...tc.targets] }).ledger.find((e) => e.key === k)?.status).toBe('invalid');
      for (const rows of [...tc.okUnits.map((u) => [{ unit: u, qty: '1' }]), []]) {
        const res = evaluateArmyCost(ctx, { ...emptyArmyCost(tc.civ, '4'), rows, targets: [...tc.targets] }).ledger;
        for (const k of tc.targets) expect(res.find((e) => e.key === k)?.status).toBe(tc.status);
      }
    }

    for (const [id, tids] of Object.entries(EXPECTED_HALF_TIDS)) expect(ARMY_COST_USAGE.bonuses[id]?.tids, id).toEqual(tids);
    for (const [id, note] of Object.entries(EXPECTED_NOTES)) expect(bonusUsage(byId(id)).find((l) => l.tool === 'armyCost')?.note, id).toBe(note);
    const order = ['sim', 'gather', 'cost', 'armyCost', 'construction', 'repair'];
    for (const b of ALL) {
      const idx = bonusUsage(b).map((l) => l.tool).filter((t) => order.includes(t)).map((t) => order.indexOf(t));
      expect(idx, b.id).toEqual([...idx].sort((a, c) => a - c));
    }
    for (const id of NEWLY_COUNTED_20) {
      expect([showEcoSourceTag(byId(id)), bonusLevel(byId(id)) !== 'none'], id).toEqual([false, true]);
    }
    const negative = (
      'Vietnamese-3 Byzantines-3 Italians-0 Muisca-0 Malay-0 Bohemians-0 Burmese-0 Franks-1 Byzantines-2 Teutons-4 ' +
      'Goths-0 Khitans-2 Chinese-team Portuguese-team Mapuche-4 Armenians-2 Burgundians-2 Spanish-1 Wei-0'
    ).split(' ');
    for (const id of [...negative, ...ALL.filter((b) => b.team).map((b) => b.id)]) {
      expect(bonusUsage(byId(id)).some((l) => l.tool === 'armyCost'), id).toBe(false);
    }
    for (const id of Object.keys(ARMY_COST_USAGE.bonuses).filter((k) => k.startsWith('Burgundians-'))) {
      expect(ARMY_COST_USAGE.bonuses[id]!.tids).not.toContain(755);
    }
    expect(ALL.filter((b) => !b.team && b.src === 'dat' && bonusUsage(b).length > 0).map((b) => b.id).sort()).toEqual([
      'Aztecs-2', 'Berbers-0', 'Berbers-2', 'Bohemians-3', 'Chinese-2', 'Gurjaras-1', 'Japanese-3',
      'Khitans-2', 'Mapuche-1', 'Mayans-1', 'Persians-1', 'Poles-0', 'Sicilians-4', 'Spanish-0', 'Turks-1',
    ]);
  });

  it('BonusBody 全站数字 .num.nw 不折行、Schema fail-closed 与 311 KB 包体导入隔离', () => {
    const turksHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Turks' }, createElement(BonusBodyContent, { b: byId('Turks-1'), core: CORE, variant: 'evidence' })));
    expect(turksHtml).toContain('data-usage="armyCost" data-on="true"');
    const franksHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks/bonus/2' }, createElement(BonusBody, { b: byId('Franks-2') })));
    expect(franksHtml).toContain('data-usage="simulator" data-on="true"');
    expect(franksHtml).toContain('data-usage="duel" data-on="true"');
    for (const b of ALL) {
      if (!bonusUsage(b).some((l) => /\d/.test(l.note))) continue;
      const html = renderToStaticMarkup(createElement(StaticRouter, { location: `/civ/${b.civ}` }, createElement(BonusBody, { b })));
      const ulMatch = /<div class="note busage">[\s\S]*?<ul>([\s\S]*?)<\/ul>/u.exec(html);
      expect(ulMatch, b.id).toBeTruthy();
      expect(ulMatch![1]!.replace(/<span class="num nw">[^<]*<\/span>/gu, '').replace(/<[^>]+>/gu, ''), b.id).not.toMatch(/\d/u);
    }

    const file = 'data/game/army_cost_usage.json';
    const valid = JSON.parse(readFileSync(file, 'utf8'));
    expect(validateDocument(file, valid).valid).toBe(true);
    for (const mutate of [
      (d: typeof valid) => { d.bonuses['Bad-team'] = { tids: [1], allFree: true, ecoOnlyUnits: [] }; },
      (d: typeof valid) => { d.bonuses['Danes-2'].tids = []; },
      (d: typeof valid) => { d.bonuses['Vikings-0'].ecoOnlyUnits = [4]; },
      (d: typeof valid) => { d.bonuses['Danes-2'].extra = 1; },
    ]) {
      const copy = structuredClone(valid);
      mutate(copy);
      expect(validateDocument(file, copy).valid).toBe(false);
    }
    const consumer = transitiveClosure([
      'src/domain/bonusUsage.ts', 'src/shared/ui/BonusBody.tsx', 'src/features/bonuses/components/BonusList.tsx',
      'src/features/bonuses/components/BonusDetail.tsx', 'src/features/civs/components/CivDetail.tsx', 'src/features/civs/components/BonusEvidenceDialog.tsx',
    ]);
    expect([consumer.has('data/game/army_research.json'), consumer.has('src/data/armyResearch.ts'), consumer.has('src/domain/armyCost.ts'), consumer.has('data/game/army_cost_usage.json')])
      .toEqual([false, false, false, true]);
    const generator = transitiveClosure(['scripts/army_cost_usage_build.ts', 'scripts/army_cost_usage_lib.ts']);
    expect([generator.has('data/game/army_cost_usage.json'), generator.has('src/data/armyCostUsage.ts'), generator.has('src/domain/bonusUsage.ts')])
      .toEqual([false, false, false]);
  });
});
