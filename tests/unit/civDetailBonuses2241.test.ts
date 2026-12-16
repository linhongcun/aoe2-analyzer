import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { allCivBonuses } from '../../src/domain/civBonus';
import { bonusLevel } from '../../src/domain/bonusUsage';
import {
  hasAppliedBonusIncomingKey,
  markAppliedBonusIncomingKey,
  matchesBonusListReturn,
  type BonusListReturnSnapshot,
} from '../../src/features/bonuses/components/useBonusListReturn';
import { matchesCivToolReturn, type CivToolSnapshot } from '../../src/features/civs/components/useCivToolReturn';
import { jumpScrollLeft } from '../../src/features/tree/logic/layout';
import {
  computeTreeAxisCorrection,
  matchesTreeNodeReturn,
  type TreeNodeReturnSnapshot,
} from '../../src/features/tree/logic/treeReturn';
import { BonusBodyContent } from '../../src/shared/ui/BonusBody';

const ALL = allCivBonuses(civs);
const byId = (id: string) => {
  const found = ALL.find((item) => item.id === id);
  if (!found) throw new Error(`missing bonus ${id}`);
  return found;
};

describe('Issue 2241 科技树双轴定位、加成回程与证据口径单测', () => {
  it('jumpScrollLeft 兼容 2 参并在 390px 窄屏确保法兰克城堡整列可见', () => {
    expect(jumpScrollLeft(496, 2000)).toBe(440);
    expect(jumpScrollLeft(880, 2000)).toBe(824);
    expect(jumpScrollLeft(496, 2954, 156, 314)).toBe(440);
    expect(jumpScrollLeft(880, 2954, 260, 314)).toBe(828);
    expect(jumpScrollLeft(880, 2152, 260, 1116)).toBe(824);
  });

  it('computeTreeAxisCorrection 在完整可见时零偏移，裁边时返回最小修正量', () => {
    const clean = computeTreeAxisCorrection({
      targetRect: { left: 90, right: 350, top: 200, bottom: 270, width: 260, height: 70 },
      scrollerRect: { left: 38, right: 352 },
      viewport: { width: 390, height: 844 },
      safeTop: 112,
      ageBandWidth: 50,
      isHeader: true,
    });
    expect(clean).toEqual({ dx: 0, dy: 0 });

    const rightClipped = computeTreeAxisCorrection({
      targetRect: { left: 94, right: 356, top: 200, bottom: 270, width: 262, height: 70 },
      scrollerRect: { left: 38, right: 352 },
      viewport: { width: 390, height: 844 },
      safeTop: 112,
      ageBandWidth: 50,
      isHeader: true,
    });
    expect(rightClipped).toEqual({ dx: 4, dy: 0 });

    const topClipped = computeTreeAxisCorrection({
      targetRect: { left: 138, right: 294, top: 80, bottom: 150, width: 156, height: 70 },
      scrollerRect: { left: 82, right: 1198 },
      viewport: { width: 1280, height: 900 },
      safeTop: 116,
      ageBandWidth: 50,
      isHeader: true,
    });
    expect(topClipped).toEqual({ dx: 0, dy: -36 });
  });

  it('matchesTreeNodeReturn 仅命中同一历史项与相邻来源', () => {
    const snap: TreeNodeReturnSnapshot = {
      sourceKey: 'k-tree',
      sourcePath: '/civ/Franks',
      sourceSearch: '?civList=q%3DFranks',
      sourceHash: '#techtree',
      sourceIdx: 2,
      civ: 'Franks',
      cmp: 'Britons',
      nodeKey: 'header:101',
      triggerKind: 'header',
      bid: 101,
      row: null,
      col: null,
      entityKind: 'b',
      entityId: 101,
      destinationPath: '/building/101',
      scrollY: 1370,
      scrollLeft: 440,
      viewportWidth: 1280,
      viewportHeight: 900,
    };
    const current = { civ: 'Franks', key: 'k-tree', pathname: '/civ/Franks', search: '?civList=q%3DFranks', hash: '#techtree' };
    expect(matchesTreeNodeReturn(snap, current, { idx: 3, pathname: '/building/101' }, { key: 'k-tree', idx: 2 })).toBe(true);
    expect(matchesTreeNodeReturn(snap, current, { idx: 4, pathname: '/building/101' }, { key: 'k-tree', idx: 2 })).toBe(false);
    expect(matchesTreeNodeReturn(snap, current, { idx: 3, pathname: '/building/82' }, { key: 'k-tree', idx: 2 })).toBe(false);
    expect(matchesTreeNodeReturn(snap, { ...current, civ: 'Britons' }, { idx: 3, pathname: '/building/101' }, { key: 'k-tree', idx: 2 })).toBe(false);
  });

  it('matchesBonusListReturn 与 incomingKey 去重保证后退不重套初始参数', () => {
    const snap: BonusListReturnSnapshot = {
      sourceKey: 'k-bon',
      sourcePath: '/bonuses',
      sourceSearch: '?q=%E5%9F%8E%E5%A0%A1',
      sourceIdx: 5,
      q: '城堡',
      cat: '',
      lv: 'none',
      targetKind: 'bonus',
      targetCiv: 'Franks',
      targetIdx: '3',
      destinationPath: '/civ/Franks/bonus/3',
      scrollY: 856,
      rowTop: 388,
      viewportWidth: 390,
    };
    expect(
      matchesBonusListReturn(
        snap,
        { key: 'k-bon', pathname: '/bonuses', search: '?q=%E5%9F%8E%E5%A0%A1' },
        { idx: 6, pathname: '/civ/Franks/bonus/3' },
        { key: 'k-bon', idx: 5 },
      ),
    ).toBe(true);
    expect(
      matchesBonusListReturn(
        snap,
        { key: 'k-bon', pathname: '/bonuses', search: '?q=%E5%9F%8E%E5%A0%A1' },
        { idx: 6, pathname: '/civ/Franks/bonus/0' },
        { key: 'k-bon', idx: 5 },
      ),
    ).toBe(false);
    const key = 'test-incoming-2241:Franks';
    expect(hasAppliedBonusIncomingKey(key)).toBe(false);
    markAppliedBonusIncomingKey(key);
    expect(hasAppliedBonusIncomingKey(key)).toBe(true);
  });

  it('matchesCivToolReturn 支持概览查看科技树锚点回退', () => {
    const snap: CivToolSnapshot = {
      sourceKey: 'k-ov',
      sourcePath: '/civ/Franks',
      sourceSearch: '',
      sourceHash: '',
      sourceIdx: 1,
      civ: 'Franks',
      targetTestId: 'civ-head-techtree',
      destinationPath: '/civ/Franks',
      destinationHash: '#techtree',
      scrollY: 0,
    };
    expect(
      matchesCivToolReturn(
        snap,
        { civ: 'Franks', key: 'k-ov', pathname: '/civ/Franks', search: '', hash: '' },
        { idx: 2, pathname: '/civ/Franks', hash: '#techtree' },
        { key: 'k-ov', idx: 1 },
      ),
    ).toBe(true);
    expect(
      matchesCivToolReturn(
        snap,
        { civ: 'Franks', key: 'k-ov', pathname: '/civ/Franks', search: '', hash: '' },
        { idx: 2, pathname: '/civ/Franks', hash: '#more' },
        { key: 'k-ov', idx: 1 },
      ),
    ).toBe(false);
  });

  it('数据样本与 BonusBody 证据口径：56 文明 281 条、城堡 47/17、法兰克三样本与阿兹特克团队', () => {
    expect(civs).toHaveLength(56);
    expect(ALL).toHaveLength(281);
    const onCount = ALL.filter((b) => bonusLevel(b) !== 'none').length;
    const allCount = ALL.filter((b) => bonusLevel(b) === 'all').length;
    const partCount = ALL.filter((b) => bonusLevel(b) === 'part').length;
    const textCount = ALL.filter((b) => bonusLevel(b) === 'none').length;
    expect([onCount, allCount, partCount, textCount]).toEqual([198, 180, 18, 83]);

    const castleAll = ALL.filter((b) => b.zh.includes('城堡'));
    const castleTextOnly = castleAll.filter((b) => bonusLevel(b) === 'none');
    expect([castleAll.length, castleTextOnly.length]).toEqual([47, 17]);

    const paladinHtml = renderToStaticMarkup(
      createElement(StaticRouter, { location: '/civ/Franks/bonus/2' }, createElement(BonusBodyContent, { b: byId('Franks-2'), core: CORE, head: false })),
    );
    expect(paladinHtml).toContain('本站计算覆盖');
    expect(paladinHtml).toContain('选择对应文明和生效时代后，工具会自动计算这项加成。');
    expect(paladinHtml).toContain('data-usage="simulator" data-on="true"');
    expect(paladinHtml).toContain('data-usage="duel" data-on="true"');
    expect(paladinHtml).toContain('href="/simulator?civ=Franks"');
    expect(paladinHtml).toContain('表中时代指加成生效时间。游侠属于帝王时代。');
    expect(paladinHtml).toContain('160');
    expect(paladinHtml).toContain('192');

    const foragerHtml = renderToStaticMarkup(
      createElement(StaticRouter, { location: '/civ/Franks/bonus/0' }, createElement(BonusBodyContent, { b: byId('Franks-0'), core: CORE, head: false })),
    );
    expect(foragerHtml).toContain('这条加成在游戏内生效，本站计算工具目前未计入。');
    expect(foragerHtml).toContain('未收录结构化对象名单和原始效果记录。生效时代以游戏原文为准。');
    expect(foragerHtml).not.toContain('暂无结构化对象明细');
    expect(foragerHtml).not.toContain('暂无本条对应的原始数据记录');

    const aztecTeamHtml = renderToStaticMarkup(
      createElement(StaticRouter, { location: '/civ/Aztecs/bonus/team' }, createElement(BonusBodyContent, { b: byId('Aztecs-team'), core: CORE, head: false })),
    );
    expect(aztecTeamHtml).toContain('团队加成在');
    expect(aztecTeamHtml).toContain('中对本文明常驻生效。');
    expect(aztecTeamHtml).toContain('圣物收益');
    expect(aztecTeamHtml).toContain('沙盘（开局模拟）');
    expect(aztecTeamHtml.indexOf('data-usage="relic" data-on="true"')).toBeLessThan(aztecTeamHtml.indexOf('data-usage="sim" data-on="false"'));
  });
});
