/**
 * Consolidated search, pinyin & build-order aliases, home storefront, pageRegistry/route retirement & suggestions,
 * simRoute/sharePage URLs, cross-deploy chunk recovery, platform, qtyStepper & AgePicker tests.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import {
  CHUNK_RELOAD_STORAGE_KEY, CHUNK_RELOAD_WINDOW_MS, clearChunkReloadMarker, decideChunkReload,
  extractEntryModuleScriptSrc, formatErrorDetail, isChunkLoadError, isCrossDeployEntryHtml,
  normalizeEntryScriptUrl, normalizeHashPath, readChunkReloadState, type ReloadStorageLike,
} from '../../src/domain/chunkRecovery';
import { MAP_CATALOG } from '../../src/data/mapCatalog';
import { extractMapInitials } from '../../src/domain/mapSearchMeta';
import { isApplePlatform, searchShortcutLabel } from '../../src/domain/platform';
import { canStepQuantity, parseStrictDecimal, stepQuantity } from '../../src/domain/qtyStepper';
import { suggestRoutes } from '../../src/domain/routeSuggestions';
import { BONUS_INLINE_LIMIT, norm, PY_RESERVE, score, search, searchGrouped, SIEGE_SEARCH_RAM_UNIT_ID, TIER, type SearchItem } from '../../src/domain/search';
import { canonicalMetaKey, PAGE_META, pageKey, sharePageUrl } from '../../src/domain/sharePage';
import { decideSimCanonical, parseUnitPath, routeWithQueryCiv, unitHashLocation, unitPath } from '../../src/domain/simRoute';
import Home from '../../src/features/home/components/Home';
import { ToolCardPreview } from '../../src/features/home/components/ToolCardPreview';
import { heroStats } from '../../src/features/home/heroStats';
import { previewIconPath, previewResourcePath, TOOL_PREVIEW_SAMPLES } from '../../src/features/home/toolPreviewSamples';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { loadTrees } from '../../src/data';
import { findTimelineSeriesSampleAt, type EcoData } from '../../src/domain/buildSim';
import { planCustomBuild } from '../../src/domain/customBuildPlanner';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { calculateProduction } from '../../src/domain/production';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d/index';
import { DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import { goalFromDraft } from '../../src/features/builds/custom/plannerAdapter';
import { DEF_A, DEF_B } from '../../src/features/duel/logic/duelPageDefaults';
import { isUnavail, resolve as resolveDuelSide } from '../../src/features/duel/logic/duelSide';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { hasEntryPlacement, LAZY_COMPONENTS, PAGES, PLACEMENT_ALLOWLIST, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';
import { ALL, HOME_GROUPS, HOME_QUICK_SECTIONS, navPlacement, sectionOf, WIKI, WIKI_MENU_SECTIONS } from '../../src/shared/nav/sections';
import { buildAgeOptions } from '../../src/shared/ui/AgePicker';
import {
  installPreloadErrorRecovery, isMarkedPreloadError, markPreloadError,
  probeCrossDeployEntry, tryRecoverCrossDeployChunkError,
} from '../../src/shared/utils/chunkRecoveryBrowser';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';
import { SIM_CTX } from './helpers/coreContext';
import { mustOk } from './helpers/sim2dFixtures';
import { buildFullSearchIndex } from './searchTestIndex';

const memStorage = (): ReloadStorageLike => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};
const renderHome = (searchStr = '') => renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search: searchStr } }, createElement(Home)));
const allow = new Set<string>(PLACEMENT_ALLOWLIST);
const isGeneratedPath = (path: string) => /^\/(unit|tech|building|civ|tree)\//.test(path);

describe('Search scoring, pinyin, aliases & route registry / retirement', () => {
  it('enforces search tier ranking, build aliases, active/retired routes & URL canonicalizers', () => {
    const sample: SearchItem[] = [
      { kind: 'unit', id: '569', zh: '游侠', en: 'Paladin', href: '/unit/569', sub: '', py: 'youxia', pyi: 'yx', aliases: ['圣骑士'] },
      { kind: 'unit', id: '38', zh: '骑士', en: 'Knight', href: '/unit/38', sub: '', py: 'qishi', pyi: 'qs' },
      { kind: 'page', id: 'sandbox', zh: '沙盘', en: 'Sandbox', href: '/sandbox', sub: '', aliases: ['开局流程', '推演'] },
    ];
    expect([norm('  Paladin '), TIER.exact > TIER.alias, score(sample[0]!, '游侠') > score(sample[0]!, 'yx'), search(sample, '圣骑士')[0]?.id, search(sample, 'yx')[0]?.id]).toEqual([
      'paladin', true, true, '569', '569',
    ]);
    expect(PAGES.find((p) => p.key === 'sandbox')?.searchAliases).toEqual(expect.arrayContaining(['开局流程', '推演']));

    for (const key of ['events', 'players', 'player-detail']) expect(PAGES.find((p) => p.key === key), key).toBeUndefined();
    expect([...LAZY_COMPONENTS]).not.toContain('Events');
    expect([...LAZY_COMPONENTS]).not.toContain('TeamBonuses');
    expect([...LAZY_COMPONENTS]).not.toContain('RelicIncome');
    expect([...LAZY_COMPONENTS]).not.toContain('GarrisonHealing');
    expect([...LAZY_COMPONENTS]).toContain('LegacyToolRedirect');
    expect([LAZY_COMPONENTS.length > 5, SECTION_GROUPS.length > 0, ALL.length > 0, HOME_GROUPS.length > 0, hasEntryPlacement(PAGES[0]!), navPlacement('/civs') !== null]).toEqual([
      true, true, true, true, true, true,
    ]);
    expect(suggestRoutes('/civz', PAGES.map((p) => ({ path: p.path, label: p.label ?? p.key }))).length).toBeGreaterThan(0);

    expect([
      pageKey('/unit/569', '?civ=Franks'), canonicalMetaKey('/unit/:id', '/unit/569', ''),
      sharePageUrl('/unit/569', '?civ=Franks', 'https://example.test/aoe2/'),
      pageKey('/formations', '?civ=Armenians'), canonicalMetaKey('/formations', '/formations', '?civ=Armenians'),
      sharePageUrl('/formations', '?civ=Armenians&route=armenians-composite-bowman-infantry', 'https://example.test/aoe2/'),
    ]).toEqual([
      '/unit/569', '/unit/569', 'https://example.test/aoe2/unit/569/?civ=Franks',
      '/formations', '/formations', 'https://example.test/aoe2/formations/?civ=Armenians&route=armenians-composite-bowman-infantry',
    ]);
    const r = parseUnitPath(unitPath(569, 'Franks', 4, [435]))!;
    expect([
      routeWithQueryCiv(r, 'Britons', ['Franks', 'Britons']).civ,
      unitHashLocation('#/unit/569?civ=Franks'),
      decideSimCanonical('/unit/569/Franks/4/435', r, { civ: 'Franks', age: 4, ids: [435] }).kind,
    ]).toEqual(['Franks', { pathname: '/unit/569', search: '?civ=Franks' }, 'keep']);
  });
});

describe('页面登记表单一真源与退役路由清理', () => {
  it('每条登记都有路由且路由表只从登记表生成，懒加载组件与登记表一一对应', () => {
    const routes = readFileSync('src/app/routes.tsx', 'utf8');
    const paths = PAGES.map((page) => page.path);
    expect([new Set(paths).size, paths.every((p) => !p.includes('?'))]).toEqual([paths.length, true]);
    expect(PAGES.find((page) => page.key === 'civs')).toMatchObject({ path: '/civs' });
    expect(PAGES.find((page) => page.key === 'civs')).not.toHaveProperty('navTo');
    expect([routes.includes('PAGE_REGISTRY.map'), routes.includes('path="*"'), /path="\/[a-z]/.test(routes)]).toEqual([true, true, false]);
    for (const page of PAGES) expect(page.component || page.redirectTo || page.redirectCivTree, page.key).toBeTruthy();

    const binding = readFileSync('src/app/pageRegistry.tsx', 'utf8');
    const used = new Set(PAGES.flatMap((page) => (page.component && page.component !== 'Home' ? [page.component] : [])));
    expect([...used].sort()).toEqual([...LAZY_COMPONENTS].sort());
    for (const id of LAZY_COMPONENTS) expect(binding, id).toContain(`${id}: lazy(`);
    expect(binding).toContain("component === 'Home'");
  });

  it('退役重定向（/dlc、/compare、/content-guide）、入口位置允许清单与静态元数据一一对应', () => {
    const dlc = PAGES.find((page) => page.key === 'dlc')!;
    expect(dlc).toMatchObject({ path: '/dlc', kind: 'redirect', redirectTo: '/civs', entry: 'none' });
    expect([dlc.component, dlc.lane, dlc.metaTitle, dlc.redirectKeepSearch, PAGES.find((p) => p.key === 'content-guide')]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    const compare = PAGES.find((page) => page.key === 'compare')!;
    expect(compare).toMatchObject({ path: '/compare', kind: 'redirect', redirectTo: '/', entry: 'none' });
    expect([compare.component, compare.lane, compare.metaTitle, compare.metaDescription, compare.redirectKeepSearch, compare.aliases, compare.searchAliases, PAGE_META['/compare']]).toEqual(
      Array(8).fill(undefined),
    );
    for (const removed of ['DlcView', 'ContentGuide', 'Compare']) expect(LAZY_COMPONENTS).not.toContain(removed);

    expect([...PLACEMENT_ALLOWLIST]).toEqual(['about-data']);
    for (const page of PAGES) if (!allow.has(page.key)) expect(hasEntryPlacement(page), `${page.key} 缺少入口或 entry: 'none' 的原因`).toBe(true);
    const about = PAGES.find((page) => page.key === 'about-data');
    expect([about?.lane, about?.entry !== 'none', sectionOf('/about-data')]).toEqual([undefined, true, undefined]);

    const declared = PAGES.filter((page) => page.metaTitle);
    for (const page of declared) {
      expect([PAGE_META[page.path]?.title, PAGE_META[page.path]?.description], page.path).toEqual([page.metaTitle, page.metaDescription]);
    }
    const declaredPaths = new Set(declared.map((page) => page.path));
    for (const path of Object.keys(PAGE_META)) if (!isGeneratedPath(path)) expect(declaredPaths.has(path), path).toBe(true);

    const script = readFileSync('scripts/page_metadata.mjs', 'utf8');
    expect([script.includes('pageRegistry.ts'), script.includes("'/market':")]).toEqual([true, false]);
    expect(PAGES.find((page) => page.key === 'builds-redirect')).toMatchObject({ path: '/builds', kind: 'redirect', redirectTo: '/sandbox', redirectKeepSearch: true, entry: 'none' });
    expect([
      PAGE_META['/builds'], Object.keys(PAGE_META).some((p) => p.startsWith('/sandbox/')),
      PAGES.filter((p) => p.path.startsWith('/patches')), PAGE_META['/patches'], Object.keys(PAGE_META).some((p) => p.startsWith('/patches/')),
    ]).toEqual([undefined, false, [], undefined, false]);
    for (const path of ['/matchup', '/matchup/scouting', '/matchup/mixed-army', '/matchup/castle-defense', '/scouting', '/mixed-army', '/castle-defense']) {
      expect([PAGES.find((p) => p.path === path), PAGE_META[path]], path).toEqual([undefined, undefined]);
    }
  });

  it('首页从分组派生，不手写页面 key 数组，且导航/百科分组与快捷入口一致', () => {
    const homeSrc = readFileSync('src/features/home/components/Home.tsx', 'utf8');
    expect([homeSrc.includes('HOME_GROUPS.map'), homeSrc.includes('HOME_QUICK_SECTIONS.filter'), homeSrc.includes('quickSections.map')]).toEqual([true, true, true]);
    expect(homeSrc).not.toMatch(/\[(?:\s*'[/a-z0-9-]+'\s*,){2,}\s*'[/a-z0-9-]+'\s*\]/);
    expect(HOME_QUICK_SECTIONS.map((s) => s.key)).toEqual(['formations', 'strategy', 'production']);
    expect(HOME_GROUPS.find((g) => g.key === 'economy')!.sections.map((s) => s.path)).toEqual(expect.arrayContaining(['/market', '/eco-payoff']));
    expect(WIKI.filter((s) => !s.hideNav).map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
    expect(WIKI_MENU_SECTIONS.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']);
  });
});

describe('首页门面与 heroStats 纯函数', () => {
  it('目录保留全部在役入口且零退役入口，Hero、百科六格、沙盘/PK 与快捷入口完整渲染', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let html: string;
    try {
      html = renderHome();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
    const pages = PAGES.filter((page) => page.kind === 'page' && page.lane && page.status !== 'planned' && !page.path.includes(':'));
    for (const page of pages) expect(html, page.path).toContain(`href="${page.path}"`);
    for (const retired of ['/compare', '/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review', '/campaigns']) {
      expect(html).not.toContain(`href="${retired}"`);
    }
    expect([
      html.match(/class="home-group"/g)?.length,
      HOME_GROUPS.flatMap((g) => g.sections).length,
      html.match(/class="home-card"/g)?.length,
      html.match(/class="home-bento-card /g)?.length,
      html.match(/class="home-quick-card"/g)?.length,
    ]).toEqual([4, pages.length, pages.length, 3, 3]);
    for (const group of HOME_GROUPS) {
      for (const frag of [`data-group="${group.key}"`, `aria-labelledby="home-${group.key}"`, `<h3 class="home-group-title" id="home-${group.key}">${group.title}</h3>`]) {
        expect(html).toContain(frag);
      }
    }
    const visibleText = html.replace(/<[^>]+>/g, '');
    for (const expected of [
      'data-testid="home-catalog"', '<h2 id="home-catalog-title">全部工具与资料</h2>',
      '<h1 id="site-title">帝国时代 II <span class="home-title-accent">分析器</span></h1>',
      `DE ${DATA_SOURCES.patch.build}`, DATA_SOURCES.patch.date, ' · 数据来源',
      'class="home-search-bar"', '搜索文明、单位、地图或工具',
      '探索百科', '按类别查资料，也可直接搜索名称。',
      'data-k="sandbox"', '<h2>沙盘</h2>',
      'data-k="duel"', '<h2>单位 PK</h2>',
      '阵容推荐', '战略', '生产与费用', '估算持续生产所需村民和费用。', '开源共建，数值可追溯。',
      '这是非官方玩家工具。你可以核对游戏数据版本、来源与补丁变化。', '核对数据来源',
      ...['蒙古', '游侠', '双刃斧', '箭塔'].map((term) => `data-search-hot="${term}"`),
      ...['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'].map((key) => `class="home-wiki-tile" data-k="${key}"`),
      ...HOME_QUICK_SECTIONS.map((s) => `data-k="${s.key}"`),
    ]) expect(html).toContain(expected);
    for (const sentence of [
      '选择文明和地图，推演开局步骤与经济曲线。',
      '配置对战双方，比较伤害并查看战斗回放。',
      '选择我方文明，查看配兵建议。',
      '估算持续生产所需村民和费用。',
    ]) expect(visibleText).toContain(sentence);
    for (const absent of ['home-tabs', 'home-hero.webp', 'home-mast', '雷达评估']) expect(html).not.toContain(absent);
  });

  it('homeWikiStats 纯函数输出随注入数据联动，且 sg/sgv 历史查询参数单次 replace 清理', () => {
    expect(heroStats({ civs: 1, units: 2, buildings: 3, techs: 4, maps: 5, bonuses: 6 }).map((item) => [item.key, item.value, item.unit])).toEqual([
      ['civs', 1, '个文明'], ['units', 2, '个系列'], ['buildings', 3, '种建筑'], ['techs', 4, '项科技'], ['maps', 5, '张标准随机地图'], ['bonuses', 6, '条（含团队）'],
    ]);
    expect(renderHome('?sg=v&sgv=1&x=2')).toBe('');
  });
});

describe('首页四卡静态样例契约与测试期防漂移', () => {
  it('四卡保持单一无参链接、aria-hidden 预览区、示例标识、pic=0 放行与窄屏两档删减', () => {
    const html = renderHome();
    const expectedPaths = {
      sandbox: '/sandbox',
      duel: '/duel',
      formations: '/formations',
      strategy: '/strategy',
      production: '/production',
    } as const;
    for (const [key, path] of Object.entries(expectedPaths)) {
      const m = new RegExp(`<a\\b[^>]*\\bdata-k="${key}"[^>]*>([\\s\\S]*?)<\\/a>`).exec(html);
      expect(m, key).not.toBeNull();
      const openTag = m![0]!.slice(0, m![0]!.indexOf('>') + 1);
      expect(openTag, `${key} exact path without query`).toContain(`href="${path}"`);
      const inner = m![1]!;
      expect(inner, `${key} preview marker`).toContain(`data-preview="${key}" aria-hidden="true"`);
      expect(inner, `${key} badge`).toContain('>示例<');
      expect(inner, `${key} no nested interactive`).not.toMatch(/<(?:a|button)\b|tabindex=/i);
    }
    expect(html.match(/data-preview="/g)?.length).toBe(5);
    expect(html).toContain('到达城堡 17:51');
    expect(html).toContain('33 村民');
    expect(html).toContain('155/192');
    expect(html).toContain('45/60');
    expect(html).toContain('游侠');
    expect(html).toContain('精锐掷矛手');
    expect(html).toContain('×44');
    expect(html).toContain('法兰克 · 帝王稳态');
    expect(html).not.toContain('×15');
    for (const w of ['5人', '4人', '6人', '0人']) expect(html).toContain(w);

    // pic=0 valid; negative/non-integer/missing returns null
    expect(previewIconPath({ kind: 'building', pic: 0 })).toBe('buildings/0.webp');
    expect(existsSync('public/img/buildings/0.webp')).toBe(true);
    expect([
      previewIconPath({ kind: 'building', pic: -1 }),
      previewIconPath({ kind: 'unit', pic: 1.5 }),
      previewIconPath(null),
      previewResourcePath('food'),
    ]).toEqual([null, null, null, 'stats/food.webp']);

    // Verify all referenced static assets match real entity pic and exist on disk
    const unitById = new Map(CORE.units.map((u) => [u.id, u]));
    const bldgById = new Map(CORE.buildings.map((b) => [b.id, b]));
    const entityIcons = [
      ...TOOL_PREVIEW_SAMPLES.sandbox.icons,
      TOOL_PREVIEW_SAMPLES.duel.left.icon,
      TOOL_PREVIEW_SAMPLES.duel.right.icon,
      ...TOOL_PREVIEW_SAMPLES.formations.units.map((u) => u.icon),
    ];
    for (const icon of entityIcons) {
      const entity = icon.kind === 'building' ? bldgById.get(icon.entityId) : unitById.get(icon.entityId);
      expect(entity?.pic, `${icon.kind}:${icon.entityId}`).toBe(icon.pic);
      const rel = previewIconPath(icon)!;
      expect(existsSync(`public/img/${rel}`), rel).toBe(true);
    }
    for (const r of TOOL_PREVIEW_SAMPLES.production.resources) {
      expect(existsSync(`public/img/${previewResourcePath(r.resource)}`), r.resource).toBe(true);
    }

    // Compact preview omits desktop condition line; CSS contains 379px and 347px progressive hiding tiers
    const compactHtml = renderToStaticMarkup(createElement(ToolCardPreview, { toolKey: 'sandbox', compact: true }));
    expect(compactHtml).not.toContain('home-pv-cond');
    expect(compactHtml).toContain('home-pv-arrival-extra');
    const homeCss = readFileSync('src/features/home/home.css', 'utf8');
    expect(homeCss).toContain('@media (max-width: 379px)');
    expect(homeCss).toContain('@media (max-width: 347px)');
    expect(homeCss).toContain('.home-pv-arrival-extra, #home .home-pv-hp { display: none; }');
    expect(homeCss).toContain('.home-pv-arrival, #home .home-pv-unit-name { display: none; }');
  });

  it('测试期实时复算核对沙盘、单位 PK、阵容推荐与生产与费用静态样例防漂移', async () => {
    const trees = await loadTrees();

    // 1. Sandbox: default generic castle plan, arrival curve sample (NOT raw step 44) & 17-point series
    const s = TOOL_PREVIEW_SAMPLES.sandbox;
    const plan = planCustomBuild({ core: CORE, trees, eco: ECO as unknown as EcoData }, goalFromDraft(DEFAULT_CUSTOM_BUILD_DRAFT));
    expect(plan.status).toBe('feasible');
    expect(plan.timeline).not.toBeNull();
    const timeline = plan.timeline!;
    const reachAge = timeline.ageUps.find((a) => a.age === 'castle')!;
    const samples = timeline.timelineSeries!.samples;
    const atArrival = findTimelineSeriesSampleAt(samples, reachAge.reachAt)!;
    expect([reachAge.reachAt, atArrival.aliveVillagers, atArrival.villagers.food, atArrival.villagers.wood]).toEqual([
      s.arrivalSec, s.totalVillagers, s.foodWorkers, s.woodWorkers,
    ]);
    const sampled = Array.from({ length: 17 }, (_, i) => findTimelineSeriesSampleAt(samples, (reachAge.reachAt * i) / 16)!);
    expect({
      food: sampled.map((x) => x.villagers.food),
      wood: sampled.map((x) => x.villagers.wood),
      total: sampled.map((x) => x.aliveVillagers),
    }).toEqual(s.series);

    // 2. Duel: default DEF_A vs DEF_B melee contact frame at 0.5s
    const d = TOOL_PREVIEW_SAMPLES.duel;
    expect([DEF_A.uid, DEF_A.civ, DEF_A.age, DEF_B.uid, DEF_B.civ, DEF_B.age]).toEqual([
      d.left.icon.entityId, d.left.civ, d.left.age, d.right.icon.entityId, d.right.civ, d.right.age,
    ]);
    const resA = resolveDuelSide(SIM_CTX, CORE.unitById, { ...DEF_A, ageSet: true }, DEF_A.uid);
    const resB = resolveDuelSide(SIM_CTX, CORE.unitById, { ...DEF_B, ageSet: true }, DEF_B.uid);
    if (isUnavail(resA) || isUnavail(resB)) throw new Error('default duel side unavailable');
    const aRows = [buildSim2dRowInput(resA, 1)];
    const bRows = [buildSim2dRowInput(resB, 1)];
    const sim = mustOk(runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }));
    const vm = buildSim2dReplayViewModel({ kind: 'one', summary: sim.summary, replay: sim.replay!, aRows, bRows, aCivZh: '法兰克', bCivZh: '日本' });
    const frameIndex = sim.replay!.times.findIndex((t) => Math.abs(t - d.sampleSec) < 0.001);
    expect(frameIndex).toBeGreaterThan(0);
    const fmStart = getSim2dFrameMetrics(vm, 0);
    const fm = getSim2dFrameMetrics(vm, frameIndex);
    expect([Math.round(fm.a.hp), Math.round(fmStart.a.hp), Math.round(fm.b.hp), Math.round(fmStart.b.hp)]).toEqual([
      d.left.hp, d.left.maxHp, d.right.hp, d.right.maxHp,
    ]);

    // 3. Formations: Franks default imperial steady route, pace=3, default assumptions, no manual n
    const f = TOOL_PREVIEW_SAMPLES.formations;
    const cf = JSON.parse(readFileSync('data/content/civ-formations.json', 'utf8')) as Array<{
      civ: string;
      routes: Array<{ id: string; age: number; goldTier?: string; units: { core: number[]; choices?: number[][] } }>;
    }>;
    const fr = cf.find((c) => c.civ === f.civ)!;
    const route = fr.routes[0]!;
    expect([route.id, route.age, route.goldTier, f.condition]).toEqual([f.routeId, f.age, f.goldTier, '法兰克 · 帝王稳态']);
    const unitIds = [...route.units.core, ...(route.units.choices?.[0] ?? [])];
    expect(unitIds).toEqual(f.units.map((u) => u.icon.entityId));
    const steady = solveFormationImperialSteady({
      ctx: { core: CORE, trees },
      civ: f.civ,
      refillUnitIds: unitIds,
      steady: defaultFormationSteadyValues(false),
    });
    expect(steady.ok).toBe(true);
    if (!steady.ok) throw new Error('formation steady failed');
    expect(steady.status).toBe('ok');
    expect((steady.heroPopMilli + steady.remainingPopMilli) / 1000).toBe(f.totalCount);
    expect(steady.rows.map((r) => [r.unitId, r.allocation?.qty, r.unitZh])).toEqual(
      f.units.map((u) => [u.icon.entityId, u.count, u.name]),
    );
    expect(unitIds.map((id) => CORE.unitById[id]!.zh)).toEqual(f.units.map((u) => u.name));

    // 4. Production: Franks castle age, 1 TC Villager + 1 Range Crossbowman, walk=3, farm=1
    const p = TOOL_PREVIEW_SAMPLES.production;
    const prod = calculateProduction(
      { core: CORE, trees },
      {
        civ: p.civ,
        age: p.age,
        walk: p.walk,
        farm: p.farm,
        techs: [],
        rows: p.rows.map((r) => ({ unit: r.unitId, building: r.buildingId, count: String(r.count) })),
      },
    );
    expect(prod.errors).toEqual([]);
    const resMap = new Map(prod.resources.map((r) => [r.key.toLowerCase(), r]));
    expect(resMap.get('food')?.spend).toBeGreaterThan(0);
    expect(p.resources.map((r) => [r.resource, r.workers])).toEqual([
      ['food', resMap.get('food')?.rounded ?? 0],
      ['wood', resMap.get('wood')?.rounded ?? 0],
      ['gold', resMap.get('gold')?.rounded ?? 0],
      ['stone', resMap.get('stone')?.rounded ?? 0],
    ]);
    expect(prod.total).toBe(p.totalWorkers);
  });
});

describe('Grouped global search: unique groups, dynamic order, primary priority & bonusMore', () => {
  const fullIndex = buildFullSearchIndex();

  it('produces unique group keys, dynamic pages/entities order, bonuses always last, and omits empty groups', () => {
    expect([searchGrouped(fullIndex, ''), searchGrouped(fullIndex, 'zzzzzz-not-found')]).toEqual([
      { groups: [], bonusMore: null }, { groups: [], bonusMore: null },
    ]);
    for (const q of ['建筑', '攻城', '冲车', '开局', '科技', '圣物', '经济']) {
      const keys = searchGrouped(fullIndex, q).groups.map((g) => g.key);
      expect([new Set(keys).size, keys[0]], q).toEqual([keys.length, 'pages']);
      if (keys.includes('bonuses')) expect(keys.at(-1), q).toBe('bonuses');
    }
    for (const q of ['市场', '城堡', '伐木']) {
      const keys = searchGrouped(fullIndex, q).groups.map((g) => g.key);
      expect([new Set(keys).size, keys[0], keys.includes('pages'), keys.at(-1)], q).toEqual([keys.length, 'entities', true, 'bonuses']);
    }
    const knight = searchGrouped(fullIndex, '骑士');
    expect([knight.groups.map((g) => g.key), knight.bonusMore]).toEqual([['entities', 'bonuses'], null]);
    expect(knight.groups[0]!.items.map((x) => x.zh)).toEqual(expect.arrayContaining(['骑士', '骑士精神', '条顿骑士', '重装骑士', '游侠']));
    for (const q of ['推荐阵容', '阵容推荐', '配兵']) expect(search(fullIndex, q)[0], q).toMatchObject({ id: 'formations', href: '/formations' });
    for (const q of ['趣味玩法', '趣味阵容']) expect(search(fullIndex, q)[0], q).toMatchObject({ id: 'formations-fun', href: '/formations?mode=fun' });
  });

  it('prioritizes primary items up to limit, caps inline bonuses at BONUS_INLINE_LIMIT, handles 0/N overflow and pure-bonus queries', () => {
    for (const q of ['建筑', '城堡', '攻城', '科技']) {
      const res = searchGrouped(fullIndex, q);
      const primaryCount = res.groups.filter((g) => g.key !== 'bonuses').reduce((sum, g) => sum + g.items.length, 0);
      const bonusGroup = res.groups.find((g) => g.key === 'bonuses')!;
      expect(bonusGroup.items.length, q).toBeLessThanOrEqual(Math.min(30 - primaryCount, BONUS_INLINE_LIMIT));
      expect([bonusGroup.shown, bonusGroup.total > bonusGroup.shown, res.bonusMore], q).toEqual([
        bonusGroup.items.length, true, { href: `/bonuses?q=${encodeURIComponent(q)}`, total: bonusGroup.total, shown: bonusGroup.shown, query: q, queryFiltered: true },
      ]);
    }
    for (const q of ['步兵', '骑兵']) {
      const res = searchGrouped(fullIndex, q);
      const [entities, bonuses] = [res.groups.find((g) => g.key === 'entities')!, res.groups.find((g) => g.key === 'bonuses')!];
      expect([entities.shown, entities.total > 30, bonuses.items, bonuses.shown, bonuses.total > 0], q).toEqual([30, true, [], 0, true]);
      expect(res.bonusMore, q).toMatchObject({ href: `/bonuses?q=${encodeURIComponent(q)}`, shown: 0, total: bonuses.total, query: q, queryFiltered: true });
    }
    for (const q of ['食物', '视野']) {
      const res = searchGrouped(fullIndex, q);
      expect([res.groups.map((g) => g.key), res.groups[0]!.items.length > BONUS_INLINE_LIMIT, res.groups[0]!.items.length <= 30, res.groups[0]!.shown, res.bonusMore], q).toEqual([
        ['bonuses'], true, true, res.groups[0]!.total, null,
      ]);
    }
    const upg = searchGrouped(fullIndex, '升级');
    expect([upg.groups.map((g) => g.key), upg.groups[0]!.items[0]?.id, upg.groups[1]!.items.length]).toEqual([['pages', 'bonuses'], 'dash-breakpoints', BONUS_INLINE_LIMIT]);
  });

  it('preserves PY_RESERVE in both primary and pure-bonus pools, handles pure-pinyin bonusMore fallback, and keeps siege ram href', () => {
    const mkPool = (kind: 'unit' | 'bonus', prefix: string, hrefBase: string): SearchItem[] => [
      ...Array.from({ length: 32 }, (_, i) => ({ kind, id: `${prefix}-txt-${i}`, zh: `${prefix}${i}`, en: `abItem${i}`, href: `${hrefBase}/${i}`, sub: kind === 'bonus' ? '不列颠 · 文明加成' : '' })),
      ...Array.from({ length: 8 }, (_, i) => ({ kind, id: `${prefix}-py-${i}`, zh: `拼音${prefix}${i}`, en: `other${i}`, href: `${hrefBase}/100${i}`, sub: kind === 'bonus' ? '法兰克 · 文明加成' : '', py: `abpy${i}` })),
    ];
    const primaryRes = searchGrouped(mkPool('unit', 'u', '/unit'), 'ab', 30);
    expect(primaryRes.groups[0]!.items.filter((x) => x.id.startsWith('u-py-')).length).toBe(PY_RESERVE);
    const bonusRes = searchGrouped(mkPool('bonus', 'b', '/civ/Britons/bonus'), 'ab', 30);
    expect([bonusRes.groups[0]!.items.length, bonusRes.groups[0]!.items.filter((x) => x.id.startsWith('b-py-')).length]).toEqual([30, PY_RESERVE]);
    expect(bonusRes.bonusMore).toMatchObject({ href: '/bonuses?q=ab', queryFiltered: true, shown: 30, total: 40 });

    const gong = searchGrouped(fullIndex, 'gong');
    expect(gong.bonusMore).toMatchObject({ queryFiltered: false, href: '/bonuses' });

    const [ramFlat, ramGrouped] = [search(fullIndex, '冲车'), searchGrouped(fullIndex, '冲车')];
    expect(ramFlat).toEqual(ramGrouped.groups.flatMap((g) => g.items));
    expect(ramFlat.find((x) => x.kind === 'page' && x.id === 'siege')?.href).toBe(`/siege?unit=${SIEGE_SEARCH_RAM_UNIT_ID}`);
  });

  it('syncs all 83 standard maps, scores multi-letter initials at TIER.abbr, and preserves cross-type/map disambiguation', () => {
    expect(MAP_CATALOG.maps.length).toBe(83);
    expect([TIER.py < TIER.abbr, TIER.abbr < TIER.sub, TIER.abbr]).toEqual([true, true, 35]);

    const allMapItems = fullIndex.filter((it) => it.kind === 'map');
    expect(allMapItems).toHaveLength(MAP_CATALOG.maps.length);
    const abbrCodes = new Set<string>();
    for (const m of MAP_CATALOG.maps) {
      const zhHits = search(fullIndex, m.name, 200);
      expect(zhHits.some((it) => it.kind === 'map' && it.id === m.id && it.href === `/maps?map=${m.id}`), `zh:${m.name}`).toBe(true);
      const enHits = search(fullIndex, m.en, 200);
      expect(enHits.some((it) => it.kind === 'map' && it.id === m.id && it.href === `/maps?map=${m.id}`), `en:${m.en}`).toBe(true);
      const initials = extractMapInitials(m.en);
      if (initials.length >= 2) {
        abbrCodes.add(initials.toLowerCase());
        const abbrHits = search(fullIndex, initials.toLowerCase(), 200);
        expect(abbrHits.some((it) => it.kind === 'map' && it.id === m.id && it.href === `/maps?map=${m.id}`), `abbr:${initials}`).toBe(true);
      }
    }
    expect([allMapItems.filter((it) => it.abbr).length, abbrCodes.size]).toEqual([34, 30]);

    // Single-letter does not trigger abbr; bf places Black Forest first; al keeps Alpine Lakes prefix tier (80)
    const bfHits = searchGrouped(fullIndex, 'bf').groups.find((g) => g.key === 'entities')!.items;
    expect(bfHits.slice(0, 5).map((x) => `${x.kind}:${x.zh}`)).toEqual([
      'map:黑森林',
      'unit:百夫长',
      'tech:边防部队',
      'tech:北方人之怒',
      'map:北方群岛',
    ]);
    const singleAbbrMap: SearchItem = { kind: 'map', id: 'single-abbr', zh: '测试', en: 'Test', abbr: 'B', href: '/maps?map=single-abbr', sub: '其他' };
    expect(score(singleAbbrMap, 'b')).toBe(0);
    expect(score(allMapItems.find((x) => x.id === 'black-forest')!, 'BF')).toBe(TIER.abbr);
    expect(score(allMapItems.find((x) => x.id === 'alpine-lakes')!, 'al')).toBe(TIER.prefix);
    expect(search(fullIndex, 'mr').filter((x) => x.kind === 'map').map((x) => x.id).sort()).toEqual(['megarandom', 'mountain-ridge', 'mountain_range']);
    for (const q of ['at', 'ti', 'vi']) {
      const top = search(fullIndex, q)[0]!;
      expect(score(top, q), q).toBeGreaterThanOrEqual(TIER.sub);
    }

    // Cross-type exact collisions preserve existing primary order with map immediately after tech
    expect(search(fullIndex, '蒙古').slice(0, 2).map((x) => `${x.kind}:${x.zh}`)).toEqual(['civ:蒙古', 'map:蒙古']);
    expect(search(fullIndex, '市场').slice(0, 2).map((x) => `${x.kind}:${x.zh}`)).toEqual(['building:市场', 'map:市场']);
    expect(search(fullIndex, '游牧').slice(0, 2).map((x) => `${x.kind}:${x.zh}`)).toEqual(['tech:游牧', 'map:游牧']);
    expect(search(fullIndex, '堡垒').slice(0, 3).map((x) => `${x.kind}:${x.zh}`)).toEqual(['tech:堡垒', 'tech:堡垒', 'map:堡垒']);
    expect(search(fullIndex, 'Nomad')[0]).toMatchObject({ kind: 'map', id: 'nomad' });
    expect(search(fullIndex, 'Fortress')[0]).toMatchObject({ kind: 'map', id: 'fortress' });
    expect(search(fullIndex, 'Steppe')[0]).toMatchObject({ kind: 'map', id: 'steppe' });

    // In-catalog duplicate Chinese names (Bogland/Morass) flag disambiguation while inline-EN Shoals/Wade do not
    const swampMaps = search(fullIndex, '沼泽').filter((x) => x.kind === 'map');
    expect(swampMaps.map((x) => [x.id, x.en, x.sub, Boolean(x.disambiguateEn)])).toEqual([
      ['bogland', 'Bogland', '封闭陆图', true],
      ['morass', 'Morass', '其他', true],
      ['golden-swamp', 'Golden Swamp', '水陆混合', false],
      ['salt-marsh', 'Salt Marsh', '水陆混合', false],
    ]);
    for (const id of ['shoals', 'wade']) {
      expect(allMapItems.find((x) => x.id === id)?.disambiguateEn, id).toBeUndefined();
    }

    // Pinyin hits (heisenlin, hsl, jjc, lvzhou/luzhou) and generic '地图' directory entry
    expect(search(fullIndex, 'heisenlin')[0]).toMatchObject({ kind: 'map', id: 'black-forest' });
    expect(search(fullIndex, 'hsl')[0]).toMatchObject({ kind: 'map', id: 'black-forest' });
    expect(search(fullIndex, 'jjc')[0]).toMatchObject({ kind: 'map', id: 'arena' });
    expect(search(fullIndex, 'lvzhou')[0]).toMatchObject({ kind: 'map', id: 'oasis' });
    expect(search(fullIndex, 'luzhou')[0]).toMatchObject({ kind: 'map', id: 'oasis' });
    const mapEntry = searchGrouped(fullIndex, '地图');
    expect(mapEntry.groups.find((g) => g.key === 'pages')?.items[0]).toMatchObject({ kind: 'page', id: 'maps', href: '/maps' });
    expect(mapEntry.groups.find((g) => g.key === 'bonuses')?.total).toBe(3);
  });
});

describe('Cross-deploy chunk recovery & browser preload recovery', () => {
  it('detects chunk errors, cross-deploy HTML changes, bounded reload window & preload recovery hooks', async () => {
    const html = '<html><head><script type="module" src="./assets/index-NEW.js"></script></head></html>';
    const src = extractEntryModuleScriptSrc(html);
    expect([
      CHUNK_RELOAD_STORAGE_KEY.length > 0, CHUNK_RELOAD_WINDOW_MS > 0,
      isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js')),
      isChunkLoadError(new Error('normal app error')),
      normalizeHashPath('#/unit/569?civ=Franks'),
      formatErrorDetail(new Error('boom')).includes('boom'),
      src, normalizeEntryScriptUrl(src, 'https://x.test/app/'),
      isCrossDeployEntryHtml(html, 'https://x.test/app/assets/index-OLD.js', 'https://x.test/app/'),
      isCrossDeployEntryHtml(html, 'https://x.test/app/assets/index-NEW.js', 'https://x.test/app/'),
    ]).toEqual([
      true, true, true, false, '#/unit/569?civ=Franks', true,
      './assets/index-NEW.js', 'https://x.test/app/assets/index-NEW.js', true, false,
    ]);

    const store = memStorage();
    expect([decideChunkReload(store, '#/duel', 1_000).shouldReload, readChunkReloadState(store, '#/duel', 1_500), decideChunkReload(store, '#/duel', 1_500).shouldReload, clearChunkReloadMarker(store, '#/duel', 1_000 + CHUNK_RELOAD_WINDOW_MS + 1)]).toEqual([true, 'already-retried', false, true]);
    const err = new Error('preload failed');
    markPreloadError(err);
    const scriptEl = { getAttribute: () => './assets/index-OLD.js', src: 'https://x.test/app/assets/index-OLD.js' };
    const fakeDoc = { baseURI: 'https://x.test/app/', querySelector: () => scriptEl, querySelectorAll: () => [scriptEl] } as unknown as Document;
    const fetch200 = (async () => ({ ok: true, status: 200, text: async () => html })) as unknown as typeof fetch;
    let reloaded = false;
    const rec = await tryRecoverCrossDeployChunkError(err, { doc: fakeDoc, win: { location: { hash: '#/duel' } } as unknown as Window, getStorage: () => memStorage(), now: () => 10_000, fetchImpl: fetch200, reload: () => { reloaded = true; } });
    expect([isMarkedPreloadError(err), await probeCrossDeployEntry({ doc: fakeDoc, fetchImpl: fetch200 }), rec.recovered, rec.reason, reloaded]).toEqual([true, 'cross-deploy', true, 'reloaded', true]);
    const listeners: Array<(ev: unknown) => void> = [];
    const cleanup = installPreloadErrorRecovery({ addEventListener: (_t: string, fn: (ev: unknown) => void) => listeners.push(fn), removeEventListener: () => {} } as unknown as Window);
    expect(listeners.length).toBeGreaterThan(0);
    cleanup();
  });
});

describe('Platform, qtyStepper & AgePicker options', () => {
  it('validates platform shortcut labels, strict decimal stepper, age options & retired atmosphere art', () => {
    const b = { min: 1, max: 10, step: 1 };
    expect([
      isApplePlatform({ platform: 'MacIntel' }), isApplePlatform({ platform: 'Win32' }), searchShortcutLabel({ platform: 'MacIntel' }), searchShortcutLabel({ platform: 'Win32' }),
      parseStrictDecimal('3.5'), parseStrictDecimal('1e3'), canStepQuantity('1', -1, b), canStepQuantity('1', 1, b), stepQuantity('2', 1, b), stepQuantity('10', 1, b),
      buildAgeOptions([2, 3, 4]).map((o) => o.age), existsSync('public/img/atmosphere'), existsSync('src/shared/utils/atmosphereArt.ts'),
      ...['src/features/search/hooks.ts', 'src/features/units/components/UnitDetail.tsx', 'src/features/units/components/UnitCatalogResults.tsx', 'src/features/units/components/UnitPreviewPanel.tsx', 'src/domain/dashboardEconomyUnits.ts'].map((f) => /cleanBuildingName\((?:u|unit|activeUnit)\.bz\)/.test(readFileSync(f, 'utf8'))),
    ]).toEqual([true, false, expect.stringContaining('K'), expect.stringContaining('K'), 3.5, null, false, true, '3', '10', [2, 3, 4], false, false, true, true, true, true, true]);
  });

  it('壳层与 CommandPalette 静态闭包零泄漏 page-metadata/productionMode/relicIncome/mapCatalog/mapModelsIndex（issue 2624）', () => {
    const walk = (roots: string[], edgeFn: (r: string) => { to?: string | null; dynamic?: boolean; typeOnly?: boolean }[]) => {
      const seen = new Set<string>(), queue = [...roots];
      while (queue.length) {
        const rel = queue.shift()!;
        if (seen.has(rel)) continue;
        seen.add(rel);
        if (!/\.(?:ts|tsx|js|jsx|mjs|cjs)$/u.test(rel)) continue;
        for (const e of edgeFn(rel)) if (e.to && !e.dynamic && !e.typeOnly && !seen.has(e.to)) queue.push(e.to);
      }
      return seen;
    };
    const visited = walk(['src/main.tsx', 'src/features/share/PageMeta.tsx', 'src/domain/shareUrl.ts', 'src/features/civs/components/CivDetailShareCard.tsx', 'src/features/search/components/CommandPalette.tsx', 'src/features/search/hooks.ts'], parseImports);
    for (const f of ['data/game/page-metadata.json', 'src/domain/productionMode.ts', 'src/data/relicIncome.ts', 'src/domain/relicIncome.ts', 'src/data/mapCatalog.ts', 'data/game/mapCatalog.json', 'src/data/mapModelsIndex.ts']) {
      expect(visited.has(f), f).toBe(false);
    }
    expect(walk(['virtual.ts'], () => [{ to: 'data/game/page-metadata.json' }]).has('data/game/page-metadata.json')).toBe(true);
  });
});
