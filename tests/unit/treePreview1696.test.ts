import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { buildTreePreviewModel, previewCostParts, previewStatusLines, previewSummary, previewTime, type TreePreviewEntity } from '../../src/domain/treePreview';
import { offColumnSpecialBuildings } from '../../src/domain/treeIdentity';
import type { Trees } from '../../src/domain/types';
import { layoutTree } from '../../src/features/tree/logic/layout';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

function entity(kind: 'u' | 't' | 'b', id: number): TreePreviewEntity {
  const found = kind === 'u' ? core.unitById[id] : kind === 't' ? core.techById[id] : core.buildingById[id];
  if (!found) throw new Error(`missing ${kind}${id}`);
  return found;
}

function balanced(text: string): boolean {
  return text.split('(').length === text.split(')').length && text.split('（').length === text.split('）').length;
}

describe('#1696 摘要抽取', () => {
  it.each([
    ['t', 576, '城镇中心无驻扎单位亦能自动射箭。'],
    ['t', 577, '骑兵攻击力 +5。'],
    ['t', 1452, '骑马弩兵的射程 +1；对步兵的攻击 +2。'],
    ['t', 34, '升级箭船、火攻箭船和巨舰。让你能建造战船、喷火船和战争巨舰，它们更强大，护甲更好。'],
    ['t', 35, '升级战船、喷火船和战争巨舰。让你能建造大型战舰、快速喷火船和大帆船，它们更强大，护甲更好。'],
    ['u', 4, '适于远程攻击敌方单位。不适于近程攻击掷矛手、轻型投石车系等单位。'],
    ['u', 359, '反骑兵步兵。适于攻击骑兵单位，尤其是象兵。不适于攻击远程士兵和步兵。'],
    ['u', 1013, '马里独特步兵，能远程进行近战攻击。移动迅捷。适于攻击步兵和攻城武器。不适于攻击远程士兵。'],
    ['u', 329, '移动迅捷的反骑兵骑兵。适于攻击骑兵单位。不适于攻击步兵、僧侣和步弓手。'],
    ['b', 82, '用于训练和升级你的独特单位，建造巨型投石机，以及研究科技。'],
    ['b', 199, '可再生食物资源。与农田类似，但通过捕鱼船建造。'],
    ['b', 1021, '可被动产生木材、食物、黄金和石料资源。需要 20 人口。'],
    ['b', 1189, '马来独特建筑，能自动攻击射程内的敌人。'],
    ['b', 2556, '用于存放所有资源并研究经济科技。'],
  ] as const)('%s%s 精确抽取', (kind, id, expected) => {
    expect(previewSummary(kind, entity(kind, id).desc)).toBe(expected);
  });

  it('升级元信息全部省略，截断与无终止标点的说明不按有效正文展示', () => {
    expect(previewSummary('u', entity('u', 4).desc)).not.toContain('升级为');
    expect(previewSummary('t', entity('t', 408).desc)).toBe('');
    expect(previewSummary('u', entity('u', 7).desc)).toBe('');
    expect(previewSummary('u', entity('u', 1908).desc)).toBe('');
    expect(previewSummary('t', '')).toBe('');
    const model = buildTreePreviewModel({
      kind: 't',
      id: 408,
      entity: entity('t', 408),
      trigger: { trigger: 'cell', mainAvail: true, cmpAvail: null },
      mainCiv: { en: 'Malians', zh: '马里' },
    });
    expect(model.summary).toBe('暂无说明');
  });
});

describe('#1696 目录基础值与状态', () => {
  it('资源固定 Food/Wood/Gold/Stone 顺序，过滤 0、负数、缺失与非有限值', () => {
    expect(previewCostParts({ Stone: 650, Gold: 3, Food: 1, Wood: 2 })).toEqual([
      { res: 'Food', label: '食物', value: 1 },
      { res: 'Wood', label: '木材', value: 2 },
      { res: 'Gold', label: '黄金', value: 3 },
      { res: 'Stone', label: '石料', value: 650 },
    ]);
    expect(previewCostParts({ Food: 0, Wood: -1, Gold: Number.NaN, Stone: Number.POSITIVE_INFINITY })).toEqual([]);
    expect(previewCostParts(entity('b', 82).cost)).toEqual([{ res: 'Stone', label: '石料', value: 650 }]);
  });

  it('tt/rt/bt 分别映射训练、研究、建造时间', () => {
    expect(previewTime('u', entity('u', 4))).toEqual({ label: '训练时间', seconds: 35 });
    expect(previewTime('t', entity('t', 576))).toEqual({ label: '研究时间', seconds: 40 });
    expect(previewTime('b', entity('b', 82))).toEqual({ label: '建造时间', seconds: 200 });
    expect(previewTime('u', { ...entity('u', 4), tt: 0 })).toBeNull();
  });

  it('单文明、四态、缺失对照和建筑入口文案精确', () => {
    expect(previewStatusLines({ trigger: 'cell', mainAvail: true, cmpAvail: null }, '马里')).toEqual(['马里 · 树中可用']);
    expect(previewStatusLines({ trigger: 'cell', mainAvail: false, cmpAvail: null }, '马里')).toEqual(['马里 · 树中不可用']);
    const cases: [boolean, boolean, string, string][] = [
      [true, true, '树中可用', '树中可用'],
      [true, false, '树中可用', '树中不可用'],
      [false, true, '树中不可用', '树中可用'],
      [false, false, '树中不可用', '树中不可用'],
    ];
    for (const [main, cmp, mainText, cmpText] of cases)
      expect(previewStatusLines({ trigger: 'cell', mainAvail: main, cmpAvail: cmp }, '葡萄牙', '法兰克')).toEqual([
        `葡萄牙 · ${mainText}`,
        `法兰克 · ${cmpText}`,
      ]);
    expect(previewStatusLines({ trigger: 'cell', mainAvail: true, cmpAvail: false }, '葡萄牙', '法兰克')[1]).toBe('法兰克 · 树中不可用');
    expect(previewStatusLines({ trigger: 'header' }, '马里')).toEqual(['建筑列头']);
    expect(previewStatusLines({ trigger: 'offcolumn' }, '葡萄牙', '法兰克')).toEqual(['葡萄牙 · 列外建筑']);
  });

  it('蛮王模型锁定身份、状态、目录值和主文明详情 URL', () => {
    const model = buildTreePreviewModel({
      kind: 't',
      id: 576,
      entity: entity('t', 576),
      trigger: { trigger: 'cell', mainAvail: true, cmpAvail: null },
      mainCiv: { en: 'Malians', zh: '马里' },
    });
    expect(model).toMatchObject({
      zh: '蛮王',
      en: 'Tigui',
      typeLabel: '独特科技',
      summary: '城镇中心无驻扎单位亦能自动射箭。',
      statusLines: ['马里 · 树中可用'],
      costLabel: '研究费',
      detailTo: '/tech/576?civ=Malians',
    });
    expect(model.costParts).toEqual([
      { res: 'Food', label: '食物', value: 200 },
      { res: 'Wood', label: '木材', value: 300 },
    ]);
    expect(model.time).toEqual({ label: '研究时间', seconds: 40 });
  });

  it('同名不同 ID 只按传入实体取数，不用名称索引', () => {
    const normal = buildTreePreviewModel({
      kind: 'u',
      id: 759,
      entity: entity('u', 759),
      trigger: { trigger: 'cell', mainAvail: true, cmpAvail: null },
      mainCiv: { en: 'Goths', zh: '哥特' },
    });
    const variant = buildTreePreviewModel({
      kind: 'u',
      id: 41,
      entity: entity('u', 41),
      trigger: { trigger: 'cell', mainAvail: true, cmpAvail: null },
      mainCiv: { en: 'Goths', zh: '哥特' },
    });
    expect(normal.zh).toBe(variant.zh);
    expect(normal.time?.seconds).toBe(16);
    expect(variant.time?.seconds).toBe(13);
    expect(normal.detailTo).toBe('/unit/759?civ=Goths');
    expect(variant.detailTo).toBe('/unit/41?civ=Goths');
  });
});

describe('#1696 全树覆盖、唯一 key 与摘要质量', () => {
  it('布局携带位置唯一 triggerKey 与对照可用态', () => {
    const layout = layoutTree(trees, 'Portuguese', 'Franks', (kind, id) => !!entity(kind, id));
    const byKey = new Map(layout.cells.map((cell) => [cell.triggerKey, cell]));
    expect(byKey.get('cell:12:2:2:t602')).toMatchObject({ avail: true, cmpAvail: true });
    expect(byKey.get('cell:87:6:0:u492')).toMatchObject({ avail: true, cmpAvail: false });
    expect(byKey.get('cell:87:7:4:t1452')).toMatchObject({ avail: false, cmpAvail: true });
    expect(byKey.get('cell:87:4:2:u39')).toMatchObject({ avail: false, cmpAvail: false });
    const bulgarians = layoutTree(trees, 'Bulgarians', null, (kind, id) => !!entity(kind, id));
    const repeated = bulgarians.cells.filter((cell) => cell.k === 'u' && cell.id === 440);
    expect(repeated.length).toBe(2);
    expect(new Set(repeated.map((cell) => cell.triggerKey)).size).toBe(2);
  });

  it('56 棵树全部格子、列头和列外建筑均可按 kind+id 组装；残缺说明显式降级', () => {
    const fallback = new Set<string>();
    let cellCount = 0;
    let headerCount = 0;
    let offCount = 0;
    for (const civEn of Object.keys(trees.t)) {
      const layout = layoutTree(
        trees,
        civEn,
        null,
        (kind, id) => !!(kind === 'u' ? core.unitById[id] : kind === 't' ? core.techById[id] : core.buildingById[id]),
      );
      expect(new Set(layout.cells.map((cell) => cell.triggerKey)).size, `${civEn} triggerKey 重复`).toBe(layout.cells.length);
      for (const cell of layout.cells) {
        const model = buildTreePreviewModel({
          kind: cell.k,
          id: cell.id,
          entity: entity(cell.k, cell.id),
          trigger: { trigger: 'cell', mainAvail: cell.avail, cmpAvail: cell.cmpAvail },
          mainCiv: { en: civEn, zh: civEn },
        });
        cellCount++;
        if (model.summary === '暂无说明') fallback.add(`${cell.k}${cell.id}`);
        else {
          expect(model.summary).toMatch(/[。！？]$/u);
          expect(model.summary).not.toContain('\n');
          expect(balanced(model.summary)).toBe(true);
        }
      }
      for (const building of layout.buildings) {
        const catalog = core.buildingById[building.bid];
        if (!catalog) continue;
        headerCount++;
        const model = buildTreePreviewModel({
          kind: 'b',
          id: building.bid,
          entity: catalog,
          trigger: { trigger: 'header' },
          mainCiv: { en: civEn, zh: civEn },
        });
        expect(model.statusLines).toEqual(['建筑列头']);
      }
      for (const building of offColumnSpecialBuildings(civEn, core.buildings, trees.t[civEn])) {
        offCount++;
        const model = buildTreePreviewModel({
          kind: 'b',
          id: building.id,
          entity: building,
          trigger: { trigger: 'offcolumn' },
          mainCiv: { en: civEn, zh: civEn },
        });
        expect(model.statusLines).toEqual([`${civEn} · 列外建筑`]);
      }
    }
    expect(cellCount).toBeGreaterThan(8000);
    expect(headerCount).toBeGreaterThan(700);
    expect(offCount).toBeGreaterThan(0);
    expect([...fallback].sort()).toEqual(['t408', 'u1908', 'u7']);
  });

  it('全目录摘要扫描不含原始换行、截断括号或半成品句', () => {
    let empty = 0;
    let nonempty = 0;
    for (const [kind, list] of [
      ['u', core.units],
      ['t', core.techs],
      ['b', core.buildings],
    ] as const) {
      for (const item of list) {
        const out = previewSummary(kind, item.desc);
        if (!out) {
          empty++;
          continue;
        }
        nonempty++;
        expect(out).toMatch(/[。！？]$/u);
        expect(out).not.toMatch(/[\r\n]/u);
        expect(balanced(out), `${kind}${item.id} ${item.zh}`).toBe(true);
      }
    }
    expect(nonempty).toBeGreaterThan(470);
    expect(empty).toBe(3);
  });
});
