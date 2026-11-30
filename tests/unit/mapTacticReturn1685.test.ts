import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { MAP_CIV_MECHANICS, MAP_TACTICS_COUNTS, getMapCivMechanics, getMapTacticsCount } from '../../src/data/mapTacticsIndex';
import {
  consumeMapTacticReturnSnapshot,
  parseMapTacticReturnSnapshots,
  resolveMapTacticReturnLanding,
  restorableExpandedTacticIds,
  upsertMapTacticReturnSnapshot,
  validateMapTacticReturnSnapshot,
} from '../../src/domain/mapTacticReturn';
import { classifyMapTacticToolLink, mapTacticToolDisplayLabel, type MapTacticsCollection } from '../../src/domain/mapTactics';
import { getMapDetailJumpLabel, getMapTopicBadges, getPureSingleMechanic } from '../../src/features/maps/mapTacticsPresentation';
import MapTacticsSection from '../../src/features/maps/components/MapTacticsSection';
import arenaRaw from '../../data/content/map-tactics-arena.json';

const arenaCatalog = arenaRaw as unknown as { maps: Record<string, MapTacticsCollection> };
const arena = arenaCatalog.maps.arena!;

describe('Issue 1685 工具入口分类', () => {
  it('有效键规则覆盖空 key、空 value、重复 key、尾随问号与坏 URL', () => {
    expect(classifyMapTacticToolLink('/siege?unit=1258&n=1&bldg=117&bage=2')).toBe('prefill');
    expect(classifyMapTacticToolLink('/builds?bo=fast-castle-boom')).toBe('prefill');
    for (const to of ['/duel', '/siege', '/construction', '/relic-income', '/production', '/eco-payoff', '/matchup/castle-defense', '/siege?', '/siege?x=', '/siege?=1', '/siege?x=1&x=2']) {
      expect(classifyMapTacticToolLink(to), to).toBe('generic');
    }
    expect(classifyMapTacticToolLink('/siege?x=1&x=2&y=3')).toBe('prefill');
  });

  it('label trim、动作词与括号异常不丢字，真实样例转换精确', () => {
    expect(mapTacticToolDisplayLabel({ label: '前往攻城拆建筑（1 台攻城锤拆封建石墙）', to: '/siege?unit=1258&n=1&bldg=117&bage=2' })).toEqual({
      kind: 'prefill',
      text: '用此示例计算 · 1 台攻城锤拆封建石墙',
    });
    expect(mapTacticToolDisplayLabel({ label: '前往攻城拆建筑', to: '/siege' }).text).toBe('打开工具 · 攻城拆建筑');
    expect(mapTacticToolDisplayLabel({ label: '打开单位 PK', to: '/duel' }).text).toBe('打开工具 · 单位 PK');
    expect(mapTacticToolDisplayLabel({ label: '查看 18 人口斥候骑兵流程', to: '/builds?bo=scouts-18' }).text).toBe('用此示例计算 · 18 人口斥候骑兵流程');
    expect(mapTacticToolDisplayLabel({ label: '  保留原文  ', to: '/duel' }).text).toBe('打开工具 · 保留原文');
    expect(mapTacticToolDisplayLabel({ label: '查看示例（）', to: '/builds?bo=x' }).text).toBe('用此示例计算 · 示例（）');
    expect(mapTacticToolDisplayLabel({ label: '查看示例（未闭合', to: '/builds?bo=x' }).text).toBe('用此示例计算 · 示例（未闭合');
    expect(mapTacticToolDisplayLabel({ label: '查看示例（外（内））', to: '/builds?bo=x' }).text).toBe('用此示例计算 · 示例（外（内））');
  });
});

describe('Issue 1685 地图战术回程快照', () => {
  const input = {
    id: 'r1',
    originKey: 'map-key',
    originIdx: 4,
    mapId: 'arena',
    mapNameZh: '竞技场',
    originSearch: 'map=arena&civ=Lithuanians',
    expandedIds: ['arena-fc-relic-control', 'missing'],
    originTacticId: 'arena-fc-relic-control',
    originTacticTitle: '立陶宛控圣物',
    toolPathname: '/duel',
  };
  it('校验、坏 JSON、LRU、POP 匹配、consume 与展开交集', () => {
    const { snapshot, items } = upsertMapTacticReturnSnapshot([], { ...input, createdAt: 10 });
    expect(validateMapTacticReturnSnapshot(snapshot)).toMatchObject({ id: 'r1' });
    expect(validateMapTacticReturnSnapshot({ ...snapshot, toolPathname: '//evil' })).toBeNull();
    expect(parseMapTacticReturnSnapshots('bad json')).toEqual([]);
    const pop = { action: 'POP' as const, state: null, entryKey: 'map-key', entryIdx: 4, search: new URLSearchParams(input.originSearch), knownIds: ['arena', 'arabia'] };
    expect(resolveMapTacticReturnLanding(items, pop)).toMatchObject({ id: 'r1' });
    expect(resolveMapTacticReturnLanding(items, { ...pop, entryIdx: 5 })).toBeNull();
    expect(restorableExpandedTacticIds(snapshot, arena)).toEqual(['arena-fc-relic-control']);
    expect(restorableExpandedTacticIds({ ...snapshot, originTacticId: 'obsolete' }, arena)).toEqual([]);
    const consumed = consumeMapTacticReturnSnapshot(items, 'r1');
    expect(resolveMapTacticReturnLanding(consumed, pop)).toBeNull();
    let many = items;
    for (let index = 0; index < 14; index += 1) many = upsertMapTacticReturnSnapshot(many, { ...input, id: `x${index}`, createdAt: index + 20 }).items;
    expect(many).toHaveLength(12);
  });

  it('隐式地图只由原条目标记或显式返回 ID 确认，不能仅凭相同查询恢复', () => {
    const { snapshot, items } = upsertMapTacticReturnSnapshot([], { ...input, originIdx: -1, originSearch: 'x=1&x=2', createdAt: 10 });
    const pop = { action: 'POP' as const, state: null, entryKey: 'map-key', entryIdx: -1, search: new URLSearchParams('x=1&x=2'), knownIds: ['arena', 'arabia'] };
    const push = { ...pop, action: 'PUSH' as const, entryKey: null, state: { mapTacticReturnId: 'r1', mapTacticReturnExplicit: true } };
    expect(resolveMapTacticReturnLanding(items, pop)).toEqual(snapshot);
    expect(resolveMapTacticReturnLanding(items, push)).toEqual(snapshot);
    for (const criteria of [
      { ...pop, entryKey: null },
      { ...pop, entryKey: 'another-key' },
      { ...push, state: { mapTacticReturnId: 'r1' } },
      { ...push, state: { ...push.state, mapTacticReturnId: 'other-visit' } },
      { ...push, action: 'REPLACE' as const },
      { ...push, action: 'POP' as const },
      { ...push, knownIds: ['arabia'] },
      { ...push, search: new URLSearchParams('x=1') },
    ]) expect(resolveMapTacticReturnLanding(items, criteria)).toBeNull();
    const conflictingMap = new URLSearchParams('map=arabia');
    expect(resolveMapTacticReturnLanding([{ ...snapshot, originSearch: conflictingMap.toString() }], { ...push, search: conflictingMap })).toBeNull();
    expect(resolveMapTacticReturnLanding(parseMapTacticReturnSnapshots(JSON.stringify(items), 100_000_000), pop)).toBeNull();
  });
});

describe('Issue 1685 目录徽标与 pure-single 受控 fixture', () => {
  it('真实计数锁定并派生四能力徽标，狼山/岛屿无专题', () => {
    expect(MAP_TACTICS_COUNTS).toMatchObject({ arena: 7, arabia: 6, nomad: 5, 'black-forest': 5 });
    expect(getMapCivMechanics('arena')).toHaveLength(3);
    expect(getMapCivMechanics('arabia')).toHaveLength(4);
    expect(getMapCivMechanics('nomad')).toHaveLength(6);
    expect(getMapCivMechanics('black-forest')).toHaveLength(0);
    expect(getMapTopicBadges({ hasTactics: true, tacticsCount: 7, mechanics: getMapCivMechanics('arena') })).toEqual(['7 战术 · 3 机制']);
    expect(getMapTopicBadges({ hasTactics: true, tacticsCount: 5, mechanics: [] })).toEqual(['5 战术']);
    expect(getMapTopicBadges({ hasTactics: false, tacticsCount: 0, mechanics: getMapCivMechanics('nomad') })).toEqual(['6 项机制']);
    expect(getMapTopicBadges({ hasTactics: false, tacticsCount: 0, mechanics: [] })).toEqual([]);
    expect(getMapTacticsCount('wolf-hill')).toBe(0);
    expect(MAP_CIV_MECHANICS['wolf-hill']).toBeUndefined();
  });

  it('pure-single 越南 fixture 完整命名，换非越南 fixture 也无越南残留', () => {
    const vietnam = { mapId: 'fixture', civEn: 'Vietnamese', civToolId: 'x', civToolLabel: 'x', chipHint: '开局显示敌方初始城镇中心位置' } as const;
    expect(getPureSingleMechanic(false, [vietnam])).toMatchObject({ civEn: 'Vietnamese' });
    expect(getMapTopicBadges({ hasTactics: false, tacticsCount: 0, mechanics: [vietnam] })).toEqual(['越南专属机制']);
    expect(getMapDetailJumpLabel({ hasTactics: false, tacticsCount: 0, mechanics: [vietnam] })).toBe('直达文明机制（越南：开局显示敌方初始城镇中心位置）');
    const franks = { ...vietnam, civEn: 'Franks' };
    expect(getMapTopicBadges({ hasTactics: false, tacticsCount: 0, mechanics: [franks] })).toEqual(['法兰克专属机制']);
    expect(getMapDetailJumpLabel({ hasTactics: false, tacticsCount: 0, mechanics: [franks] })).not.toContain('越南');
  });

  it('pure-single Section 默认直出唯一机制、不渲染文明筛选，且无越南硬编码残留', () => {
    const vietnam = { mapId: 'fixture', civEn: 'Vietnamese', civToolId: 'x', civToolLabel: 'x', chipHint: '开局显示敌方初始城镇中心位置' } as const;
    const Slot = ({ civ }: { civ: string }) => createElement('h5', { tabIndex: -1 }, `机制 ${civ}`);
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/maps?map=fixture'] },
        createElement(MapTacticsSection, {
          mapId: 'fixture',
          mapNameZh: '受控图',
          collection: null,
          MechanicsSlot: Slot,
          writeTactics: () => undefined,
          beforeTool: () => undefined,
          mechanicsOverride: [vietnam],
        }),
      ),
    );
    expect(html).toContain('机制 Vietnamese');
    expect(html).not.toContain('文明选择');
    expect(html).not.toContain('查看越南游牧机制');
  });
});
