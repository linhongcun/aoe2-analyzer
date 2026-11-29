// Issue 1681：第二批阿拉伯/游牧/黑森林战术与文明机制精确内容、固定 eco 事实和联合态计数单测
import { describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import arenaTacticsRaw from '../../data/content/map-tactics-arena.json';
import arabiaTacticsRaw from '../../data/content/map-tactics-arabia.json';
import nomadTacticsRaw from '../../data/content/map-tactics-nomad.json';
import blackForestTacticsRaw from '../../data/content/map-tactics-black-forest.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { MAP_CIV_MECHANICS, MAP_TACTICS_COUNTS } from '../../src/data/mapTacticsIndex';
import { ARABIA_MECHANIC_CARDS, NOMAD_MECHANIC_CARDS } from '../../src/features/maps/mapCivMechanicCards';
import { DEFAULT_MAP_TACTICS_FILTERS, filterMapTactics, type MapTacticsCatalog } from '../../src/domain/mapTactics';

const shardRaws = {
  arena: arenaTacticsRaw,
  arabia: arabiaTacticsRaw,
  nomad: nomadTacticsRaw,
  'black-forest': blackForestTacticsRaw,
} as const;
const shards = Object.fromEntries(Object.entries(shardRaws).map(([key, value]) => [key, value as unknown as MapTacticsCatalog])) as Record<string, MapTacticsCatalog>;
const catalog = {
  schemaVersion: 1,
  dataVersion: 'DE Update 188329',
  maps: Object.fromEntries(Object.entries(shards).map(([key, shard]) => [key, shard.maps[key]!])),
} as MapTacticsCatalog;

describe('Issue 1681 第二批三图精确内容、机制事实与联合态计数', () => {
  const arabia = catalog.maps.arabia!;
  const nomad = catalog.maps.nomad!;
  const blackForest = catalog.maps['black-forest']!;

  it('四图计数冻结为 7/6/5/5，总 23；机制 3/4/6/0 且文明互不重叠', () => {
    expect(MAP_TACTICS_COUNTS).toEqual({ arena: 7, arabia: 6, nomad: 5, 'black-forest': 5 });
    expect(Object.values(catalog.maps).reduce((sum, collection) => sum + collection.tactics.length, 0)).toBe(23);
    expect(arabia.tactics).toHaveLength(6);
    expect(nomad.tactics).toHaveLength(5);
    expect(blackForest.tactics).toHaveLength(5);
    expect(MAP_CIV_MECHANICS['black-forest']).toBeUndefined();
    const seen = new Set<string>();
    for (const items of Object.values(MAP_CIV_MECHANICS)) {
      for (const item of items) {
        expect(seen.has(item.civEn), item.civEn).toBe(false);
        seen.add(item.civEn);
      }
    }
    expect(seen.size).toBe(13);
  });

  it('第二批战术 ID、时代/分类、双层关联与工具链精确命中冻结范围', () => {
    expect(arabia.tactics.map((t) => t.id)).toEqual([
      'arabia-feudal-scouts',
      'arabia-feudal-archers',
      'arabia-maa-archers',
      'arabia-castle-cav-ca',
      'arabia-forward-tower',
      'arabia-small-wall-fc',
    ]);
    expect(arabia.tactics.find((t) => t.id === 'arabia-maa-archers')?.ages).toEqual(['dark', 'feudal']);
    expect(arabia.tactics.find((t) => t.id === 'arabia-small-wall-fc')?.ages).toEqual(['dark', 'feudal', 'castle']);
    expect(arabia.tactics.find((t) => t.id === 'arabia-forward-tower')).toMatchObject({
      tier: 'trick',
      category: 'asymmetric',
      attachesToFrameworks: ['arabia-maa-archers', 'arabia-feudal-scouts'],
      countersFrameworks: ['arabia-feudal-archers', 'arabia-castle-cav-ca'],
    });

    expect(nomad.tactics.map((t) => t.id)).toEqual([
      'nomad-dock-fish-boom',
      'nomad-feudal-water-control',
      'nomad-fc-castle-uu',
      'nomad-tc-contest',
      'nomad-land-tower-rush',
    ]);
    expect(nomad.tactics.find((t) => t.id === 'nomad-feudal-water-control')?.category).toBe('water');
    expect(nomad.tactics.find((t) => t.id === 'nomad-dock-fish-boom')?.tools.map((tool) => tool.to)).toEqual(['/builds?bo=hybrid-fish-18', '/production']);
    expect(nomad.tactics.find((t) => t.id === 'nomad-dock-fish-boom')?.targetRouteNotes?.[0]).toContain('仅作单码头渔船节奏参考');
    expect(nomad.tactics.find((t) => t.id === 'nomad-dock-fish-boom')?.mechanics[1]).toContain('受初始木材、海岸形状与本局地图脚本约束');

    expect(blackForest.tactics.map((t) => t.id)).toEqual([
      'bf-early-choke-wall',
      'bf-multi-tc-imp-boom',
      'bf-imp-siege-gunpowder-push',
      'bf-sneak-villager-contest',
      'bf-imp-tree-cut',
    ]);
    expect(blackForest.tactics.find((t) => t.id === 'bf-early-choke-wall')?.category).toBe('control');
    expect(blackForest.tactics.find((t) => t.id === 'bf-imp-tree-cut')?.ages).toEqual(['imperial']);
    for (const collection of [arabia, nomad, blackForest]) {
      for (const tactic of collection.tactics) {
        expect(tactic.tools.length, tactic.id).toBeGreaterThan(0);
      }
    }
  });

  it('锁定不可用/替代文明、匈奴小墙注记、高丽投石车勘误与两段逐字 callout', () => {
    const scouts = arabia.tactics.find((t) => t.id === 'arabia-feudal-scouts')!;
    expect(scouts.unavailableCivs).toMatchObject({
      civs: ['Aztecs', 'Incas', 'Mapuche', 'Mayans', 'Muisca', 'Tupi'],
      missingBuildingIds: [101],
    });
    const maa = arabia.tactics.find((t) => t.id === 'arabia-maa-archers')!;
    expect(maa.unavailableCivs).toMatchObject({ civs: ['Incas', 'Mapuche', 'Muisca', 'Tupi'], missingUnitIds: [74] });
    expect(maa.unavailableCivs?.civs).not.toContain('Aztecs');
    expect(maa.unavailableCivs?.civs).not.toContain('Mayans');

    const wall = arabia.tactics.find((t) => t.id === 'arabia-small-wall-fc')!;
    const huns = wall.applicableCivs.find((item) => item.civ === 'Huns')!;
    expect(huns.boundBuildings).toEqual([72]);
    expect(huns.missingNote).toMatchObject({ buildingIds: [70] });
    expect(huns.missingNote?.note).toContain('木栅栏或军事建筑围口');

    const push = blackForest.tactics.find((t) => t.id === 'bf-imp-siege-gunpowder-push')!;
    const koreans = push.applicableCivs.find((item) => item.civ === 'Koreans')!;
    expect(koreans.boundUnits).toEqual(expect.arrayContaining([5, 36]));
    for (const id of [280, 550, 588]) expect(koreans.boundUnits ?? []).not.toContain(id);
    expect(koreans.missingNote?.unitIds).toEqual(expect.arrayContaining([550, 588]));
    expect(koreans.reason).toContain('没有中型或重型投石车');
    expect(koreans.missingNote?.note).toContain('不得把投石车绑给高丽');

    const contest = nomad.tactics.find((t) => t.id === 'nomad-tc-contest')!;
    expect(contest.callout).toEqual({
      tone: 'warn',
      title: '先核对开局停战与赛事规则',
      bullets: [
        '赛事手册建议：3 农无城镇中心开局，前 3 分钟（游戏时间）或地图停战期内禁止攻击敌方单位，也禁止故意在敌方城镇中心射程内落首座城镇中心。',
        '匹配地图可启用停战，各赛事可另定规则。仅在本局允许自由交战时争抢。',
      ],
    });
    const cut = blackForest.tactics.find((t) => t.id === 'bf-imp-tree-cut')!;
    expect(cut.callout).toEqual({
      tone: 'info',
      title: '哪些单位能切树',
      bullets: [
        '中型与重型投石车、高棉重弩战象及其精锐型具备切树任务。攻城战象没有这项任务。',
        '高丽无中型或重型投石车。开林耗时受树林厚度与操作影响，本站未实测统一耗时。',
      ],
    });
  });

  it('固定单位/建筑费用与切树事实按 DE 188329 锁定，韩国人不得拥有中投/重投', () => {
    expect(CORE.buildingById[101]?.cost).toMatchObject({ Wood: 175 });
    expect(CORE.unitById[448]).toMatchObject({ hp: 45 });
    expect(CORE.unitById[448]?.cost).toMatchObject({ Food: 80 });
    expect(CORE.unitById[4]?.cost).toMatchObject({ Wood: 25, Gold: 45 });
    expect(CORE.buildingById[79]?.cost).toMatchObject({ Wood: 35, Stone: 125 });
    expect(CORE.buildingById[1665]?.cost).toMatchObject({ Wood: 50, Stone: 175 });
    expect(CORE.buildingById[45]?.cost).toMatchObject({ Wood: 150 });
    expect(CORE.buildingById[109]?.cost).toMatchObject({ Wood: 275, Stone: 100 });
    expect(CORE.buildingById[82]?.cost).toMatchObject({ Stone: 650 });

    expect(CORE.unitById[550]?.civs).toHaveLength(50);
    for (const civ of ['Chinese', 'Huns', 'Jurchens', 'Khitans', 'Koreans', 'Turks']) expect(CORE.unitById[550]?.civs).not.toContain(civ);
    expect(CORE.unitById[588]?.civs).toHaveLength(15);
    for (const civ of ['Chinese', 'Huns', 'Koreans', 'Turks']) expect(CORE.unitById[588]?.civs).not.toContain(civ);
    for (const id of [550, 588]) {
      expect(CORE.unitById[id]?.desc).toContain('摧毁树木');
    }
    for (const id of [1120, 1122]) {
      expect(CORE.unitById[id]?.atks).toContainEqual(['树木', 100]);
      expect(CORE.unitById[id]?.desc).toContain('摧毁树木');
    }
    expect(CORE.unitById[1746]?.atks?.some(([name]) => name === '树木')).toBe(false);
    expect(CORE.unitById[1746]?.desc).not.toContain('摧毁树木');
  });

  it('阿拉伯/游牧机制卡逐字骨架、顺序与固定 eco/civ 事实一致，立陶宛不伪造 eco 行', () => {
    expect(ARABIA_MECHANIC_CARDS.map((card) => card.civ)).toEqual(['Khmer', 'Mongols', 'Chinese', 'Lithuanians']);
    expect(NOMAD_MECHANIC_CARDS.map((card) => card.civ)).toEqual(['Persians', 'Malians', 'Spanish', 'Sicilians', 'Huns']);
    expect(ARABIA_MECHANIC_CARDS[0]).toMatchObject({
      title: '高棉 · 升时代与建筑前置',
      summary: '升时代与解锁建筑可跳过建筑前置。',
      note: 'DE 188329 · 标准阿拉伯开局仍需支付升级所需资源。',
    });
    expect(ARABIA_MECHANIC_CARDS[0]?.entries).toEqual([
      { heading: '农田交付', text: '农田食物免交付。' },
      { heading: '村民避袭', text: '村民可以进房屋避袭。' },
    ]);
    expect(NOMAD_MECHANIC_CARDS[0]).toMatchObject({
      title: '波斯 · 首座城镇中心完工',
      summary: '首座城镇中心完工后，获得 50 肉、50 木。',
      note: 'DE 188329 · 游牧无初始城镇中心。规划首码头时先核对现有木材。',
    });
    expect(NOMAD_MECHANIC_CARDS[4]?.entries).toEqual([
      { heading: '房屋', text: '免建房屋，初始木材 −100。' },
      { heading: '首码头预算', text: '先扣除首座城镇中心所需木材，再判断能否开码头。' },
    ]);

    const civText = new Map(civs.map((civ) => [civ.en, civ.bon.join('\n')]));
    expect(civText.get('Khmer')).toContain('不需要建筑即可升级到下一时代或者解锁其他建筑');
    expect(civText.get('Mongols')).toContain('猎人工作速度 +40%');
    expect(civText.get('Chinese')).toContain('初始村民数 +3，但是木材 -50 且食物 -200');
    expect(civText.get('Lithuanians')).toContain('每座城镇中心提供的食物 +100');

    const eco = ecoRaw as unknown as {
      civEco: Record<string, { name: string; requires?: number[]; effects: { kind?: string; res?: number; v?: number; target?: string }[] }[]>;
    };
    expect(eco.civEco.Mongols?.[0]?.effects).toContainEqual({ attr: 'workRate', kind: 'attr', op: 'mul', target: 'task:hunt', v: 1.4 });
    const persiansPostTc = eco.civEco.Persians?.find((item) => item.name === 'Post-TC +50f +50w');
    expect(persiansPostTc?.effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'res', res: 0, v: 50 }),
        expect.objectContaining({ kind: 'res', res: 1, v: 50 }),
      ]),
    );
    const siciliansPostTc = eco.civEco.Sicilians?.find((item) => item.name === 'Post-TC +100s');
    expect(siciliansPostTc?.effects).toContainEqual(expect.objectContaining({ kind: 'res', res: 2, v: 100 }));
    expect(eco.civEco.Malians?.find((item) => item.name === 'C-Bonus, TC Wood cost')?.requires).toEqual([307]);
    expect(eco.civEco.Spanish?.find((item) => item.name === 'C-Bonus, TC constr time')?.requires).toEqual([307]);
    expect(eco.civEco.Huns?.map((item) => item.name)).toEqual(expect.arrayContaining(['C-Bonus, -100w', 'C-Bonus, Start w/ Horse']));
    expect(eco.civEco.Lithuanians?.some((item) => item.name.includes('+100f') || item.name.includes('Town Center food'))).toBe(false);
  });

  it('联合态通用战术计数来自真实 JSON/filter：波斯/马里/西班牙/西西里 4、匈奴 5、越南 0；阿拉伯机制国均实际命中', () => {
    for (const [civ, count] of [
      ['Persians', 4],
      ['Malians', 4],
      ['Spanish', 4],
      ['Sicilians', 4],
      ['Huns', 5],
      ['Vietnamese', 0],
    ] as const) {
      const result = filterMapTactics(nomad.tactics, { ...DEFAULT_MAP_TACTICS_FILTERS, civ });
      expect(result.items, civ).toHaveLength(count);
    }
    for (const [civ, count] of [
      ['Khmer', 6],
      ['Mongols', 4],
      ['Chinese', 5],
      ['Lithuanians', 3],
    ] as const) {
      const result = filterMapTactics(arabia.tactics, { ...DEFAULT_MAP_TACTICS_FILTERS, civ });
      expect(result.items, civ).toHaveLength(count);
    }
    for (const tactic of nomad.tactics) {
      expect(tactic.applicableCivs.some((item) => item.civ === 'Vietnamese'), tactic.id).toBe(false);
      expect(tactic.targetCivs.some((item) => item.civ === 'Vietnamese'), tactic.id).toBe(false);
    }
  });
});
