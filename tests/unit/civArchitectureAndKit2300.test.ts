import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { coreStaticViolations, parseImports, sourceFiles } from '../../scripts/check-layers.mjs';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ARCH_SETS, civArchSet, isArchSetId, type ArchSetId, type ArchSetMeta } from '../../src/domain/civArchitecture';
import { buildingFirstParagraph } from '../../src/domain/civBuildings';
import { civRegionalUnitItems } from '../../src/domain/civKit';
import { civStatus } from '../../src/domain/civStatus';
import { trees, units } from './helpers';

const EXPECTED_ARCH: Record<string, number> = {
  Armenians: 6,
  Aztecs: 5,
  Bengalis: 7,
  Berbers: 4,
  Bohemians: 8,
  Britons: 2,
  Bulgarians: 8,
  Burgundians: 2,
  Burmese: 10,
  Byzantines: 6,
  Celts: 2,
  Chinese: 3,
  Cumans: 11,
  Danes: 13,
  Dravidians: 7,
  Ethiopians: 9,
  Franks: 2,
  Georgians: 6,
  Goths: 1,
  Gurjaras: 7,
  Hindustanis: 7,
  Huns: 1,
  Incas: 12,
  Italians: 6,
  Japanese: 3,
  Jurchens: 3,
  Khitans: 3,
  Khmer: 10,
  Koreans: 3,
  Lithuanians: 8,
  Magyars: 8,
  Malay: 10,
  Malians: 9,
  Mapuche: 12,
  Mayans: 5,
  Mongols: 3,
  Muisca: 12,
  Persians: 4,
  Poles: 8,
  Portuguese: 6,
  Romans: 6,
  Saracens: 4,
  Saxons: 2,
  Shu: 3,
  Sicilians: 6,
  Slavs: 8,
  Spanish: 6,
  Tatars: 11,
  Teutons: 1,
  Tupi: 12,
  Turks: 4,
  Varangians: 13,
  Vietnamese: 3,
  Vikings: 13,
  Wei: 3,
  Wu: 3,
};

const EXPECTED_PARAGRAPHS: Record<number, string> = {
  1021: '葡萄牙独特经济建筑。可被动产生木材、食物、黄金和石料资源。需要 20 人口。',
  1189: '马来独特建筑，能自动攻击射程内的敌人。用于建造和升级船只，通过捕鱼船存放食物，并可以在海上和其他玩家进行贸易。',
  1251: '保加利亚独特防御工事，可用于训练独特单位。各单位可在内部进行驻扎，获得保护。远程士兵和村民可发射额外的炮弹。提供 20 人口。无法被敌方僧侣招降。',
  1665: '西西里独特防御工事，可用于训练独特单位和长矛兵系。各单位可在内部进行驻扎，获得保护。远程士兵和村民可发射额外的炮弹。解锁靶场和马厩。',
  1734: '波兰独特建筑。用于存放食物和研究农耕科技。可立即收集附近新建农田 10% 的食物。提供 5 人口。建造在果树丛或其他食物来源附近可加快食物采集速度。',
  1754: '印度斯坦和波斯的独特经济建筑。可对 8 格范围内的贸易车提供治疗并提升其速度。',
  1806: '亚美尼亚和格鲁吉亚的独特修道院。用于训练和升级僧侣。驻守圣物可以产生黄金。村民和修道院单位可以在内部驻扎，获得保护。村民和圣物可提供额外的炮弹。无法被敌方僧侣招降。',
  1808: '亚美尼亚和格鲁吉亚的独特移动存放点。用于存放木材、石料、黄金和打猎所获食物。可将其指派到一处资源旁，并使其停留在资源附近直至该处资源被耗尽。',
  1889: '契丹独特的可再生食物来源。提供一定量的食物，休牧后必须重建。每个牧场一次只能有两名村民工作。无法被敌方僧侣招降。',
  2556: '用于存放所有资源并研究经济科技。提供 5 个人口。建造资源附近以加快采集速度。是农田、市场的前置建筑。',
};

describe('civilization architecture metadata', () => {
  it('covers all 56 catalog civilizations with the pinned architecture sets', () => {
    expect(Object.keys(ARCH_SETS).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(civs).toHaveLength(56);
    expect(Object.keys(EXPECTED_ARCH).sort()).toEqual(civs.map((c) => c.en).sort());
    const counts = new Map<number, number>();
    for (const c of civs) {
      expect(c.archSet, c.en).toBe(EXPECTED_ARCH[c.en]);
      expect(isArchSetId(c.archSet), c.en).toBe(true);
      counts.set(c.archSet, (counts.get(c.archSet) ?? 0) + 1);
    }
    expect([...counts.keys()].sort((a, b) => a - b)).toHaveLength(13);
    expect(Array.from({ length: 13 }, (_, i) => counts.get(i + 1) ?? 0)).toEqual([3, 5, 10, 4, 2, 8, 4, 6, 2, 3, 2, 4, 3]);
    const centralId = 1 as ArchSetId;
    const central: ArchSetMeta | undefined = civArchSet(centralId);
    expect(central).toMatchObject({ zh: '中欧', en: 'Central European' });
    expect(civArchSet(2)?.zh).toBe('西欧');
    expect(civArchSet(3)?.zh).toBe('东亚');
    expect(civArchSet(4)?.zh).toBe('中东');
    expect(civArchSet(5)?.zh).toBe('中美洲');
    expect(civArchSet(6)?.zh).toBe('地中海');
    expect(civArchSet(7)?.zh).toBe('南亚');
    expect(civArchSet(8)?.zh).toBe('东欧');
    expect(civArchSet(9)?.zh).toBe('非洲');
    expect(civArchSet(10)?.zh).toBe('东南亚');
    expect(civArchSet(11)?.zh).toBe('中亚');
    expect(civArchSet(12)?.zh).toBe('南美洲');
    expect(civArchSet(13)?.zh).toBe('北欧');
    expect(civArchSet(0)).toBeUndefined();
    expect(civArchSet(14)).toBeUndefined();
    expect(isArchSetId(1.5)).toBe(false);
  });
});

describe('building first paragraphs', () => {
  it('preserves the complete first official paragraph for all unique and regional buildings', () => {
    expect(Object.keys(EXPECTED_PARAGRAPHS)).toHaveLength(10);
    for (const [idText, expected] of Object.entries(EXPECTED_PARAGRAPHS)) {
      const id = Number(idText);
      const building = CORE.buildings.find((b) => b.id === id);
      expect(building, String(id)).toBeDefined();
      const first = buildingFirstParagraph(building!.desc);
      expect(first, String(id)).toBe(expected);
      expect(first).not.toContain('升级：');
      expect(first).not.toContain('\n');
    }
    expect(buildingFirstParagraph('')).toBe('');
    expect(buildingFirstParagraph('  首段。\n升级：后续段。')).toBe('首段。');
  });
});

describe('civilization regional unit line items', () => {
  const byCiv = new Map(civs.map((c) => [c.en, civRegionalUnitItems(c, CORE.units, CORE.techs)]));

  it('matches trees.json availability for every civilization', () => {
    for (const c of civs) {
      const items = byCiv.get(c.en)!;
      const status = civStatus(trees, c.en);
      const expected = units.filter((u) => u.type === 'RegionalUnit' && status['u' + u.id] === 1).map((u) => u.id);
      expect(items.flatMap((item) => item.stages.map((u) => u.id)).sort((a, b) => a - b), c.en).toEqual(expected.sort((a, b) => a - b));
    }
  });

  it('has the pinned totals, ordering, relation marks and real upgrade order', () => {
    const flat = [...byCiv.values()].flat();
    expect([...byCiv.values()].filter((items) => items.length > 0)).toHaveLength(51);
    expect(flat).toHaveLength(103);
    expect(flat.reduce((n, item) => n + item.stages.length, 0)).toBe(179);
    expect([1, 2, 3, 4].map((len) => flat.filter((item) => item.stages.length === len).length)).toEqual([37, 60, 2, 4]);
    expect([flat.filter((item) => item.related).length, flat.filter((item) => !item.related).length]).toEqual([57, 46]);
    for (const c of civs) {
      const items = byCiv.get(c.en)!;
      const sorted = [...items].sort((a, b) => Number(b.related) - Number(a.related) || a.root.age - b.root.age || a.root.id - b.root.id);
      expect(items, c.en).toEqual(sorted);
    }
    expect(byCiv.get('Aztecs')![0]!.stages.map((u) => u.id)).toEqual([751, 753, 752]);
    expect(byCiv.get('Aztecs')![0]!.related).toBe(false);
    expect(byCiv.get('Mayans')![0]!.stages.map((u) => u.id)).toEqual([751, 753, 752]);
    expect(byCiv.get('Mayans')![0]!.related).toBe(true);
    expect(byCiv.get('Muisca')![0]!.stages.map((u) => u.id)).toEqual([2550, 2588, 2552, 2554]);
    expect(byCiv.get('Portuguese')!.map((item) => item.stages.map((u) => u.id))).toEqual([[2700]]);
    expect(byCiv.get('Cumans')!.find((item) => item.root.id === 329)!.stages.map((u) => u.id)).toEqual([329]);
    expect(byCiv.get('Dravidians')!.find((item) => item.root.id === 1132)!.stages.map((u) => u.id)).toEqual([1132]);
    for (const en of ['Bulgarians', 'Georgians', 'Japanese', 'Magyars', 'Slavs']) expect(byCiv.get(en), en).toEqual([]);
  });
});

describe('core static import boundary', () => {
  it('keeps the detail entry and architecture module statically independent from core data', () => {
    const edges = (sourceFiles as () => string[])().flatMap((file) => (parseImports as (f: string) => unknown[])(file));
    const violations = (coreStaticViolations as (e: unknown[], isolated: string[], target: string) => unknown[])(
      edges,
      ['src/app/CivDetailPage.tsx', 'src/domain/civArchitecture.ts'],
      'src/data/core.ts',
    );
    expect(violations).toEqual([]);
  });
});
