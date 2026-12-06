import { createElement as h, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { resolveBuildMapEnv, type ResolvedBuildMapEnv } from '../../src/domain/buildMapEnv';
import { createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import { buildMapArenaTacticsModel } from '../../src/domain/mapArenaTactics';
import type { MapPhysicalModel } from '../../src/domain/mapModel';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import type { Trees } from '../../src/domain/types';
import BuildOrderList from '../../src/features/builds/BuildOrderList';
import { useBuildMapNotice } from '../../src/features/builds/useBuildMapNotice';
import { compareBuilds, formatCountDiff, formatIdleDiff, formatTimeDiff, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { MapArenaTacticsPanel } from '../../src/features/maps/components/MapArenaTacticsPanel';
import MapPhysicalWorkbench from '../../src/features/maps/components/MapPhysicalWorkbench';
import { defaultOverlayFor } from '../../src/features/maps/mapAnalysisParams';
import type { MapAnalysisAge, MapAnalysisState, MapWorkbenchSlotContext } from '../../src/features/maps/mapWorkbenchContract';
import { buildMapWorkbenchViewModel } from '../../src/features/maps/mapWorkbenchViewModel';

let core: Core;
let trees: Trees;
let analysisCtx: Required<MapAnalysisContext>;
let arena: MapPhysicalModel;
let relicData: RelicIncomeData;

beforeAll(async () => {
  const [loadedCore, loadedTrees] = await Promise.all([loadCore(), loadTrees()]);
  core = loadedCore;
  trees = loadedTrees;
  analysisCtx = createMapAnalysisContext(core, trees);
  arena = getMapPhysicalModel('arena')!;
  expect(arena).toBeDefined();
  expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
  relicData = RELIC_INCOME_RAW as RelicIncomeData;
});

function makeSlotCtx(civ: string, age: MapAnalysisAge, switchAge: (a: MapAnalysisAge) => void = () => undefined): MapWorkbenchSlotContext {
  const state: MapAnalysisState = {
    size: '1v1',
    role: 'solo',
    route: null,
    seed: 'typical',
    civ,
    opp: 'Franks',
    age,
    overlay: defaultOverlayFor(civ, age),
    pos: 'offense',
    rtech: [],
    builders: 8,
    relics: 5,
    rmin: 20,
    herd: 'sheep',
    goldpos: 'unknown',
  };
  const derived = buildMapWorkbenchViewModel({ model: arena, state, analysisCtx, relicData });
  return {
    mapId: 'arena',
    model: arena,
    state,
    analysisCtx,
    relicData,
    relicStatus: 'ready',
    derived,
    actions: {
      patchState: () => undefined,
      switchSize: () => undefined,
      switchRole: () => undefined,
      selectRoute: () => undefined,
      switchAge,
      switchOverlay: () => undefined,
      retryRelic: () => undefined,
    },
  };
}

function textOf(node: { children: unknown[] }): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child as { children: unknown[] }))).join('');
}

function cutRowHtml(cutSection: string, unitId: number): string {
  const marker = `data-tactics-cut-unit="${unitId}"`;
  const start = cutSection.indexOf(marker);
  expect(start, `missing ${marker}`).toBeGreaterThan(-1);
  const next = cutSection.indexOf('data-tactics-cut-unit="', start + marker.length);
  return next === -1 ? cutSection.slice(start) : cutSection.slice(start, next);
}

describe('地图与开局闭环 P2 精修及 4 文件拆分回归', () => {
  it('AC1：高棉封建态卡 5 顶栏/降级横幅/按钮落点/1120 与 1122 微标及预览后缀正确，且 55 国零回归', async () => {
    const khmerFeudalHtml = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Khmer', 2) })));
    const cutSection = khmerFeudalHtml.slice(khmerFeudalHtml.indexOf('data-tactics-card="backForestCut"'));
    expect(cutSection).toContain('map-wb-pill-warn nw">须升至城堡时代解锁</span>');
    expect(cutSection).toContain('高棉当前时代尚未解锁切树单位（须升至城堡时代解锁），下方预览城堡/帝王时代可用切树路线。');
    expect(cutSection).toContain('切至城堡时代查看切树');
    expect(cutSection).not.toContain('高棉城堡即可切树');

    const unit1120 = cutRowHtml(cutSection, 1120);
    expect(unit1120).toContain('重弩战象切树');
    expect(unit1120).toContain('城堡解锁');
    expect(unit1120).toContain('当前时代未解锁（城堡预览）');

    const unit1122 = cutRowHtml(cutSection, 1122);
    expect(unit1122).toContain('重弩战象切树');
    expect(unit1122).toContain('帝王解锁');
    expect(unit1122).toContain('当前时代未解锁（帝王预览）');
    expect(unit1122).not.toContain('高棉城堡即可切树');

    // 高棉封建点击按钮应切至城堡时代（age=3），而非帝王（age=4）
    const switchAge = vi.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Khmer', 2, switchAge) })));
    });
    const cutBtn = renderer.root.findAllByType('button').find((b) => textOf(b) === '切至城堡时代查看切树');
    expect(cutBtn).toBeDefined();
    await act(async () => {
      cutBtn!.props.onClick();
    });
    expect(switchAge).toHaveBeenCalledWith(3);

    // 高棉城堡与帝王态恢复「高棉城堡即可切树」
    const khmerCastleCut = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Khmer', 3) }))).split(
      'data-tactics-card="backForestCut"',
    )[1]!;
    expect(khmerCastleCut).toContain('map-wb-pill-good nw">高棉城堡即可切树</span>');
    expect(khmerCastleCut).not.toContain('切至城堡时代查看切树');
    expect(cutRowHtml(khmerCastleCut, 1120)).not.toContain('当前时代未解锁');
    expect(cutRowHtml(khmerCastleCut, 1122)).toContain('当前时代未解锁（帝王预览）');

    const khmerImpCut = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Khmer', 4) }))).split(
      'data-tactics-card="backForestCut"',
    )[1]!;
    expect(khmerImpCut).toContain('map-wb-pill-good nw">高棉城堡即可切树</span>');
    expect(khmerImpCut).not.toContain('当前时代未解锁');

    // 非高棉对照：法兰克封建指向帝王（switchAge(4)），匈奴保底，孟加拉帝王已解锁
    const franksSwitch = vi.fn();
    await act(async () => {
      renderer = create(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Franks', 2, franksSwitch) })));
    });
    const franksBtn = renderer.root.findAllByType('button').find((b) => textOf(b) === '切至帝王时代查看切树');
    expect(franksBtn).toBeDefined();
    await act(async () => {
      franksBtn!.props.onClick();
    });
    expect(franksSwitch).toHaveBeenCalledWith(4);

    const hunsCut = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Huns', 2) }))).split(
      'data-tactics-card="backForestCut"',
    )[1]!;
    expect(hunsCut).toContain('map-wb-pill-warn nw">仅点状保底切树（效率较低）</span>');

    const bengalisImpCut = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx('Bengalis', 4) }))).split(
      'data-tactics-card="backForestCut"',
    )[1]!;
    expect(bengalisImpCut).toContain('map-wb-pill-good nw">当前时代已解锁切树</span>');
  });

  it('AC3：卡 1 顶栏石料 KPI 对法兰克/印加保留 1 位小数，对无折扣文明保持整数不补 .0', () => {
    const cases: readonly [string, MapAnalysisAge, string, string | null][] = [
      ['Franks', 3, '552.5 / 1,750 石', '552.5 石'],
      ['Franks', 4, '487.5 / 1,750 石', '487.5 石'],
      ['Incas', 3, '552.5 / 1,750 石', '552.5 石'],
      ['Incas', 4, '552.5 / 1,750 石', '552.5 石'],
      ['Britons', 3, '650 / 1,750 石', null],
    ];
    for (const [civ, age, expectedKpi, expectedNote] of cases) {
      const html = renderToStaticMarkup(h(MemoryRouter, null, h(MapArenaTacticsPanel, { ctx: makeSlotCtx(civ, age) })));
      const card1 = html.slice(html.indexOf('data-tactics-card="castleDrop"'), html.indexOf('data-tactics-card="wallBreach"'));
      expect(card1, `${civ}@${age}`).toContain(expectedKpi);
      if (expectedNote) {
        expect(card1, `${civ}@${age} highlight`).toContain(expectedNote);
      } else {
        expect(card1, `${civ}@${age} no trailing .0`).not.toContain('650.0');
      }
    }
  });

  it('AC4：useBuildMapNotice 锁存无效地图提示并在主动选图或切入已建模/未建模图时清空', async () => {
    let latest!: ReturnType<typeof useBuildMapNotice>;
    function Harness({ env, cleaned }: { env: ResolvedBuildMapEnv; cleaned: string | null }) {
      latest = useBuildMapNotice(env, cleaned);
      return h('div', null, latest.mapStatusNotice?.text ?? '');
    }

    const unknownEnv = resolveBuildMapEnv('invalid', null);
    const genericEnv = resolveBuildMapEnv(null, null);
    const arenaEnv = resolveBuildMapEnv('arena', null);
    const blackForestEnv = resolveBuildMapEnv('black-forest', null);

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(h(Harness, { env: unknownEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice?.text).toBe('链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。');

    // 模拟 URL 清理后进入 cleanedMapNotice，再被自定义自动求解 writeUrl 清掉 location.state
    await act(async () => {
      renderer.update(h(Harness, { env: genericEnv, cleaned: unknownEnv.notice }));
    });
    expect(latest.mapStatusNotice?.text).toBe('链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。');

    await act(async () => {
      renderer.update(h(Harness, { env: genericEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice?.text).toBe('链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。');

    // 主动选图（清空全部地图提示）立即清空
    await act(async () => {
      latest.clearAllMapNotices();
    });
    expect(latest.mapStatusNotice).toBeNull();

    // 重新进入无效态并锁存，路由切至已建模图或已知未建模图时自动清空无效锁存
    await act(async () => {
      renderer.update(h(Harness, { env: unknownEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice?.text).toContain('链接中的地图参数无效');
    await act(async () => {
      renderer.update(h(Harness, { env: arenaEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice).toBeNull();
    await act(async () => {
      renderer.update(h(Harness, { env: genericEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice).toBeNull();

    // 切至已知未建模图（优先级：unmodeled_known > latchedInvalid）
    await act(async () => {
      renderer.update(h(Harness, { env: unknownEnv, cleaned: null }));
    });
    await act(async () => {
      renderer.update(h(Harness, { env: blackForestEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice?.text).toContain('黑森林');
    await act(async () => {
      renderer.update(h(Harness, { env: genericEnv, cleaned: null }));
    });
    expect(latest.mapStatusNotice?.text).toContain('黑森林');
  });

  it('AC4：BuildOrderList 在 ?map=invalid 清理后点击通用标准陆图立即清空提示', async () => {
    function LocationProbe() {
      const loc = useLocation();
      return h('span', { 'data-t': 'loc' }, `${loc.search}|${JSON.stringify(loc.state)}`);
    }
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(h(MemoryRouter, { initialEntries: ['/builds?map=invalid'] }, h(BuildOrderList), h(LocationProbe)));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(textOf(renderer.root)).toContain('链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。');
    const genericBtn = renderer.root.findAllByType('button').find((b) => textOf(b) === '通用标准陆图');
    expect(genericBtn).toBeDefined();
    await act(async () => {
      genericBtn!.props.onClick();
    });
    expect(renderer.root.findAllByProps({ 'data-testid': 'build-map-env-status' })).toHaveLength(0);
  });

  it('AC5：MapPhysicalWorkbench 收到递增 reselectToken 时同参无卸载清空 interactionNotice 且保留 shareSearchRef', async () => {
    let params = new URLSearchParams('map=arena&civ=Sicilians&overlay=1665');
    const shareSearchRef = createRef<string | null>() as { current: string | null };
    let renderer!: ReactTestRenderer;
    const renderWorkbench = (token: number) =>
      h(
        MemoryRouter,
        null,
        h(MapPhysicalWorkbench, {
          mapId: 'arena',
          model: arena,
          params,
          onUpdateParams: (next) => {
            params = next;
          },
          shareSearchRef,
          reselectToken: token,
        }),
      );

    await act(async () => {
      renderer = create(renderWorkbench(0));
    });
    for (let i = 0; i < 30 && renderer.root.findAllByProps({ id: 'map-wb-civ', className: 'cp-trigger' }).length === 0; i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    }
    // 等异步 core/trees 加载完成
    for (let i = 0; i < 30 && !shareSearchRef.current; i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    }
    expect(shareSearchRef.current).toContain('civ=Sicilians');

    // 我方文明切为 Franks -> 回到 map=arena 并产生城楼切换提示
    const selfCivPicker = renderer.root.findByProps({ id: 'map-wb-civ', label: '我方文明' });
    await act(async () => {
      selfCivPicker.props.onChange('Franks');
    });
    await act(async () => {
      renderer.update(renderWorkbench(0));
    });
    expect(params.toString()).toBe('map=arena');
    expect(textOf(renderer.root.findByProps({ 'data-testid': 'map-wb-status-notice' }))).toContain('叠加建筑已从城楼切换为城堡');

    // 查询串仍为 map=arena，仅递增 reselectToken -> 清空旧提示且不损坏 shareSearchRef
    await act(async () => {
      renderer.update(renderWorkbench(1));
    });
    expect(renderer.root.findAllByProps({ 'data-testid': 'map-wb-status-notice' })).toHaveLength(0);
    expect(shareSearchRef.current).toBe('map=arena');
  });

  it('AC6：4 文件拆分后对外导出完整兼容', () => {
    expect(typeof buildMapArenaTacticsModel).toBe('function');
    expect(typeof MapArenaTacticsPanel).toBe('function');
    expect(typeof BuildOrderList).toBe('function');
    expect(typeof resolveCompareSlot).toBe('function');
    expect(typeof compareBuilds).toBe('function');
    expect(formatTimeDiff(600, 570)).toEqual({ text: 'B 早 0:30', tone: 'good' });
    expect(formatIdleDiff(10, 20)).toEqual({ text: 'B 多 0:10', tone: 'warn' });
    expect(formatCountDiff(3, 1, '处', true)).toEqual({ text: 'B 少 2 处', tone: 'good' });

    const slot = resolveCompareSlot({
      ctx: { core, trees, eco: ECO },
      source: { kind: 'template', boId: 'fast-castle-knights', civ: 'Franks' },
      currentResult: null,
      savedItems: [],
    });
    expect(slot).not.toBeNull();
    expect(compareBuilds(slot!, slot!).groups).toHaveLength(7);
  });
});
