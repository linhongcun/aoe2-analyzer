import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import { evaluateCombatSide, formatCombatNumber } from '../../src/domain/dashboardCombatBreakpoints';
import { damageByClass } from '../../src/domain/duel';
import { parseSide } from '../../src/domain/duelState';
import { makeSimContext } from '../../src/domain/simulator';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { filterTeamBonusHighlights } from '../../src/domain/dashboardCombatTeamBonuses';
import type { Trees } from '../../src/domain/types';

const trees = JSON.parse(readFileSync('data/game/trees.json', 'utf8')) as Trees;
const ctx = makeSimContext(CORE.techs, trees);
const data = computeDashboardCombatData({
  ctx,
  civs,
  units: CORE.units,
  unitById: CORE.unitById,
  techs: CORE.techs,
  trees,
  resolveBonusLevel: bonusLevel,
});

function expectClose(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-9);
}

describe('issue 1797 combat dashboard pure domain derivations', () => {
  it('关键击杀阈值 14 张纯单变量卡片锁定 DE 188329 双口径回归基线', () => {
    expect(data.breakpoints).toHaveLength(14);
    const actual = data.breakpoints.map((card) => [
      card.id,
      card.before.hitThreshold,
      card.after.hitThreshold,
      card.before.expectedHits,
      card.after.expectedHits,
      Number(formatCombatNumber(card.before.damagePerHit)),
      Number(formatCombatNumber(card.after.damagePerHit)),
    ]);
    expect(actual).toEqual([
      ['knight-forge', 13, 12, 13, 12, 8, 9],
      ['knight-crossbow-no-cross', 4, 4, 4, 4, 10, 11],
      ['persian-team-knight-crossbow', 4, 3, 4, 3, 10, 12],
      ['loom-villager-defense', 7, 20, 8, 25, 4, 2],
      ['fletching-loom-villager', 20, 14, 25, 17, 2, 3],
      ['bohemians-chemistry-crossbow', 20, 17, 24, 20, 5, 6],
      ['lithuanians-relic-knight', 13, 10, 13, 10, 8, 10],
      ['sicilians-bdr-pikeman-knight', 5, 8, 5, 8, 24, 15.2],
      ['sicilians-bdr-camel-knight', 10, 13, 10, 13, 13, 9.4],
      ['persians-castle-parthian-ca', 14, 24, 17, 28, 5, 3],
      ['ethiopians-royal-heirs-leitis', 6, 8, 6, 8, 20, 17],
      ['ethiopians-royal-heirs-ratha-shotel', 10, 25, 12, 28, 5, 2],
      ['varangians-team-knight-longsword', 7, 6, 7, 6, 9, 10],
      ['khitans-team-firelancer-hca', 4, 3, 4, 3, 25, 27],
    ]);
    expect(data.breakpoints.find((card) => card.id === 'sicilians-bdr-cavalier')).toBeUndefined();
    expect(data.breakpoints.find((card) => card.id === 'knight-crossbow-no-cross')!.crossed).toBe(false);
    expect(data.breakpoints.map((card) => card.changeSummary).join('\n')).not.toContain('匈牙利');
    expect(data.breakpoints.find((card) => card.id === 'knight-forge')!.changeSummary).toContain('匈奴骑士');
    expect(data.breakpoints.find((card) => card.id === 'sicilians-bdr-pikeman-knight')!.after.bdr.netPositive).toBe(true);
    expect(data.breakpoints.find((card) => card.id === 'sicilians-bdr-camel-knight')!.after.bdr.netPositive).toBe(true);
    expect(formatCombatNumber(2.4000000000000004)).toBe('2.4');
  });

  it('断点链接严格使用 4 段 duel 协议、变化前/后双端 1v1、群战变体、圣物参数与模拟器预填路径', () => {
    const forge = data.breakpoints.find((card) => card.id === 'knight-forge')!;
    expect(forge.duelBefore1v1Href).toBe('/duel?a=38.Huns.3.&b=38.Persians.3.&m=1');
    expect(forge.duel1v1Href).toBe('/duel?a=38.Huns.3.67&b=38.Persians.3.&m=1');
    expect(forge.duel5v5Href).toContain('&m=n&na=5&nb=5');
    expect(forge.duelBudgetHref).toContain('&m=r&bud=1000');
    expect(forge.simHref).toBe('/unit/38/Huns/3/67?tab=sim');

    const relic = data.breakpoints.find((card) => card.id === 'lithuanians-relic-knight')!;
    expect(relic.duelBefore1v1Href).toBe('/duel?a=38.Lithuanians.3.&b=38.Persians.3.&m=1');
    expect(relic.duel1v1Href).toBe('/duel?a=38.Lithuanians.3.&b=38.Persians.3.&m=1&ra=2');
    expect(relic.simHref).toBe('/unit/38/Lithuanians/3?tab=sim&relics=2');

    const sicilians = data.breakpoints.find((card) => card.id === 'sicilians-bdr-pikeman-knight')!;
    expect(sicilians.simHref).toMatch(/^\/unit\/38\/Sicilians\/3\/[\d,]+\?tab=sim$/);
    expect(sicilians.simHref).not.toContain('simulator?unit=');
    expect(sicilians.bonusDetailHref).toBe('/civ/Sicilians/bonus/2');
  });

  it('高倍类别克制锁定 25 条规范条目与 14 个升级线组，PK 链接均触发正类别加伤', () => {
    expect(data.highCounters.entryCount).toBe(25);
    expect(data.highCounters.groupCount).toBe(14);
    expect(data.highCounters.groups.map((group) => `${group.rootId}:${group.category}:${group.members.length}`)).toEqual([
      '1258:攻城武器:3',
      '1744:攻城武器:2',
      '1263:战象:1',
      '93:战象:3',
      '93:骑兵:3',
      '93:骆驼:3',
      '879:战象:2',
      '329:骑兵:2',
      '1263:骆驼:1',
      '1263:骑兵:1',
      '440:攻城武器:1',
      '751:僧侣:1',
      '83:重型攻城武器:1',
      '448:僧侣:1',
    ]);
    const elephantTargets = data.highCounters.groups.filter((group) => group.category === '战象').map((group) => group.peak.targetCiv);
    expect(elephantTargets).not.toContain('Bengalis');

    for (const group of data.highCounters.groups) {
      for (const entry of group.members) {
        const url = new URL(entry.duelHref, 'https://example.test');
        const a = parseSide(url.searchParams.get('a'), { uid: 83, civ: 'Huns', age: 1, techs: [] });
        const b = parseSide(url.searchParams.get('b'), { uid: 83, civ: 'Huns', age: 1, techs: [] });
        const ea = evaluateCombatSide(ctx, CORE.unitById, a);
        const eb = evaluateCombatSide(ctx, CORE.unitById, b);
        const row = damageByClass(ea.fighter, eb.fighter).find((item) => item.category === entry.category);
        expect(row?.damage, `${entry.unit.zh} vs ${entry.targetUnit.zh} ${entry.category}`).toBeGreaterThan(0);
      }
    }
  });

  it('负护甲双口径、属性 24、bit 1/2、诸葛弩边界与洞察锚点计数全部锁定', () => {
    expect(data.negativeArmor.meleeCount).toBe(6);
    expect(data.negativeArmor.allCount).toBe(22);
    expect(data.negativeArmor.categoryGroups.map((group) => [group.category, group.rows.length])).toEqual([
      ['近战', 6],
      ['骑乘减伤', 12],
      ['骑射手', 4],
    ]);

    expect(data.specialMechanisms.bonusDamageReductions.map((item) => [item.civEn, item.reduction, item.targetCount])).toEqual([
      ['Sicilians', 0.4, 197],
      ['Bengalis', 0.25, 10],
    ]);
    expect(data.specialMechanisms.ignoreArmorLines).toHaveLength(4);
    expect(data.specialMechanisms.ignoreArmorLines.every((line) => line.ignoreBit === 1)).toBe(true);
    expect(data.specialMechanisms.ignoreArmorLines.flatMap((line) => line.units.map((unit) => unit.id))).toEqual([831, 832, 1234, 1236, 1800, 1802, 1904, 1907]);
    expect(data.specialMechanisms.ignoreArmorLines.filter((line) => line.alsoResistsIgnoreArmor).map((line) => line.rootId)).toEqual([831, 1904]);
    expect(data.specialMechanisms.ignoreArmorTechs.map((tech) => [tech.techId, tech.civEn])).toEqual([[832, 'Dravidians']]);
    expect(data.specialMechanisms.resistIgnoreArmorCount).toBe(53);
    expectClose(data.specialMechanisms.chuKoNuBoundary.mainArrowDamage, 1);
    expect(data.specialMechanisms.chuKoNuBoundary.mechanisms.some((mechanism) => mechanism.kind === 'multi-projectile')).toBe(true);
    expect(data.specialMechanisms.insightGroups).toHaveLength(7);
    expect(data.specialMechanisms.insightUniqueCount).toBe(10);
  });

  it('54/56 国团队加成严格五分类、副标签、建模计数、排除贸易项与确定性首轮覆盖正确', () => {
    expect(data.teamBonuses.totalKept).toBe(54);
    expect(data.teamBonuses.totalCivs).toBe(56);
    expect(data.teamBonuses.excluded.map((row) => row.civEn).sort()).toEqual(['Bengalis', 'Spanish']);
    expect(data.teamBonuses.countsByCategory).toEqual({ speed: 12, unlock: 3, combat: 12, eco: 16, vision: 11 });
    expect(data.teamBonuses.countsByLevel).toEqual({ all: 27, part: 2, none: 25 });
    expect(data.teamBonuses.rows.filter((row) => row.hasWaterMapTag).map((row) => row.civEn).sort()).toEqual(['Dravidians', 'Japanese', 'Malay', 'Sicilians', 'Vikings']);
    expect(data.teamBonuses.rows.filter((row) => row.agePrereq !== 'none').map((row) => row.civEn).sort()).toEqual(['Berbers', 'Italians', 'Vietnamese']);
    expect(data.teamBonuses.rows.filter((row) => row.hasCompoundVisionTag).map((row) => row.civEn).sort()).toEqual(['Ethiopians', 'Sicilians']);
    expect(data.teamBonuses.rows.filter((row) => row.bonusLevel === 'part').map((row) => row.civEn).sort()).toEqual(['Aztecs', 'Burgundians']);
    expect(new Set(data.teamBonuses.rows.slice(0, 5).map((row) => row.category))).toEqual(new Set(['speed', 'unlock', 'combat', 'eco', 'vision']));
    expect(data.teamBonuses.rows[0]!.bonusHref).toBe(`/civ/${data.teamBonuses.rows[0]!.civEn}/bonus/team`);

    expect(filterTeamBonusHighlights(data.teamBonuses.rows, { query: '视野' }).length).toBeGreaterThanOrEqual(13);
    expect(filterTeamBonusHighlights(data.teamBonuses.rows, { waterOnly: true })).toHaveLength(5);
    expect(filterTeamBonusHighlights(data.teamBonuses.rows, { ageOnly: true })).toHaveLength(3);
  });

  it('新增纯域模块不静态依赖核心数据适配器，保持分层隔离', () => {
    for (const file of ['dashboardCombat.ts', 'dashboardCombatBreakpoints.ts', 'dashboardCombatCounters.ts', 'dashboardCombatMechanisms.ts', 'dashboardCombatTeamBonuses.ts']) {
      const source = readFileSync(`src/domain/${file}`, 'utf8');
      expect(source).not.toContain('../data/core');
      expect(source).not.toContain('src/data/core');
      expect(source).not.toContain('data/game/units.json');
    }
  });
});
