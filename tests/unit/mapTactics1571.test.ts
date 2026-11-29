// Issue 1571：地图战术库 Schema、DE 188329 科技树双向校验、单源派生、URL 编解码与懒加载单测
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mapCatalog from '../../data/game/mapCatalog.json';
import treesRaw from '../../data/game/trees.json';
import arenaTacticsRaw from '../../data/content/map-tactics-arena.json';
import arabiaTacticsRaw from '../../data/content/map-tactics-arabia.json';
import nomadTacticsRaw from '../../data/content/map-tactics-nomad.json';
import blackForestTacticsRaw from '../../data/content/map-tactics-black-forest.json';
// @ts-expect-error scripts/*.mjs has no declaration
import { planChanges } from '../../scripts/ci-scope.mjs';
import { validateDocument } from '../../scripts/content-schema.mjs';
import validateMapTactics from '../../src/content/schema/compiled/map-tactics.mjs';
import { civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { loadMapTactics, resetMapTacticsCache } from '../../src/data/mapTactics';
import {
  MAP_CIV_MECHANICS,
  MAP_TACTICS_COUNTS,
  getCivMapMechanicLinks,
  getMapCivMechanics,
  getMapCivMechanicsCount,
  getMapTacticsCount,
  hasMapCivContent,
  hasMapCivMechanics,
  hasMapTactics,
} from '../../src/data/mapTacticsIndex';
import { ARENA_CASTLE_CIVS } from '../../src/features/maps/arenaCastleGold';
import { NOMAD_REVEAL_CIV } from '../../src/features/maps/nomadReveal';
import { civStatus } from '../../src/domain/civStatus';
import {
  DEFAULT_MAP_TACTICS_FILTERS,
  MAP_TACTIC_AGES,
  MAP_TACTIC_CATEGORIES,
  MAP_TACTIC_SOURCE_KINDS,
  MAP_TACTIC_TIERS,
  assertMapTacticsIntegrity,
  decodeMapTacticsQuery,
  deriveRelatedTricks,
  encodeMapTacticsQuery,
  filterMapTactics,
  resolveJumpFilters,
  type MapTacticsCatalog,
} from '../../src/domain/mapTactics';
import { decodeSiege } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';
import Maps from '../../src/features/maps/Maps';
import { PAGES } from '../../src/shared/nav/pageRegistry';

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
const trees = treesRaw as unknown as Trees;
const arena = catalog.maps.arena!;
const validMapIds = new Set(mapCatalog.maps.map((m) => m.id));
const validCivNames = new Set(civs.map((c) => c.en));
const buildOrderIds = new Set(buildOrders.map((b) => b.id));
const staticRoutes = new Set(PAGES.filter((p) => p.kind !== 'redirect' && !/[:*]/.test(p.path)).map((p) => p.path));

afterEach(() => {
  vi.unstubAllGlobals();
  resetMapTacticsCache();
});

describe('Issue 1571 Schema 与预编译校验器守卫', () => {
  it('四份真实按图分片同时通过 content-schema 与预编译校验器，且每片恰好一张同名地图', () => {
    for (const [mapId, shard] of Object.entries(shards)) {
      const file = `data/content/map-tactics-${mapId}.json`;
      expect(validateDocument(file, shard).valid).toBe(true);
      expect(validateMapTactics(shard)).toBe(true);
      expect(Object.keys(shard.maps)).toEqual([mapId]);
      expect(shard.maps[mapId]?.mapId).toBe(mapId);
    }
    expect(validateMapTactics(catalog)).toBe(true);
  });

  it('枚举常量与 Schema 定义完全一致', () => {
    const schema = JSON.parse(readFileSync('data/schemas/content-map-tactics.json', 'utf8')) as {
      $defs: {
        tactic: { properties: { tier: { enum: string[] }; ages: { items: { enum: string[] } }; category: { enum: string[] } } };
        source: { properties: { kind: { enum: string[] } } };
      };
    };
    expect([...schema.$defs.tactic.properties.tier.enum].sort()).toEqual([...MAP_TACTIC_TIERS].sort());
    expect([...schema.$defs.tactic.properties.ages.items.enum].sort()).toEqual([...MAP_TACTIC_AGES].sort());
    expect([...schema.$defs.tactic.properties.category.enum].sort()).toEqual([...MAP_TACTIC_CATEGORIES].sort());
    expect([...schema.$defs.source.properties.kind.enum].sort()).toEqual([...MAP_TACTIC_SOURCE_KINDS].sort());
  });

  it('拒绝未知字段、双层字段违规、空串、坏链接、未来日期与内部来源用语，并放行大写文明深链', () => {
    const withCivLink = structuredClone(catalog);
    withCivLink.maps.arena!.tactics[0]!.tools.push({ label: '法兰克详情', to: '/civ/Franks' });
    expect(validateMapTactics(withCivLink)).toBe(true);

    const extraTop = { ...structuredClone(catalog), extra: true };
    expect(validateMapTactics(extraTop)).toBe(false);

    const frameworkWithRefs = structuredClone(catalog);
    frameworkWithRefs.maps.arena!.tactics[0]!.attachesToFrameworks = ['arena-fc-boom'];
    expect(validateMapTactics(frameworkWithRefs)).toBe(false);

    const trickMissingRefs = structuredClone(catalog);
    const trick = trickMissingRefs.maps.arena!.tactics.find((t) => t.tier === 'trick')!;
    delete trick.countersFrameworks;
    expect(validateMapTactics(trickMissingRefs)).toBe(false);

    const emptyTitle = structuredClone(catalog);
    emptyTitle.maps.arena!.tactics[0]!.title = '';
    expect(validateMapTactics(emptyTitle)).toBe(false);

    const badUrl = structuredClone(catalog);
    badUrl.maps.arena!.tactics[0]!.sources[0]!.url = 'file:///etc/passwd';
    expect(validateMapTactics(badUrl)).toBe(false);

    const jsTool = structuredClone(catalog);
    jsTool.maps.arena!.tactics[0]!.tools[0]!.to = 'javascript:alert(1)';
    expect(validateMapTactics(jsTool)).toBe(false);

    const extTool = structuredClone(catalog);
    extTool.maps.arena!.tactics[0]!.tools[0]!.to = 'https://evil.example/siege';
    expect(validateMapTactics(extTool)).toBe(false);

    const futureDate = structuredClone(catalog);
    futureDate.maps.arena!.checkedAt = '2099-01-01';
    expect(validateMapTactics(futureDate)).toBe(false);

    const commitText = structuredClone(catalog);
    commitText.maps.arena!.tactics[0]!.summary = '参考 commit abcdef12 数据';
    expect(validateMapTactics(commitText)).toBe(false);

    const internalPath = structuredClone(catalog);
    internalPath.maps.arena!.tactics[0]!.sources[0]!.label = '参见 data/game/units.json';
    expect(validateMapTactics(internalPath)).toBe(false);
  });
});

describe('Issue 1571 引用完整性与单源反向派生', () => {
  it('竞技场精确包含 6 条主流框架 + 1 条奇招且去重引用 27 国', () => {
    expect(() => assertMapTacticsIntegrity(catalog)).not.toThrow();
    expect(arena.tactics.filter((t) => t.tier === 'framework')).toHaveLength(6);
    expect(arena.tactics.filter((t) => t.tier === 'trick')).toHaveLength(1);
    const allCivs = new Set<string>();
    for (const tactic of arena.tactics) {
      for (const item of tactic.applicableCivs) allCivs.add(item.civ);
      for (const civ of tactic.unavailableCivs?.civs ?? []) allCivs.add(civ);
      for (const item of tactic.targetCivs) allCivs.add(item.civ);
    }
    expect(allCivs.size).toBe(27);
  });

  it('单源反向派生框架上的可挂载与被针对奇招列表', () => {
    const related = deriveRelatedTricks(arena.tactics);
    expect(related.get('arena-fc-relic-control')?.counteredByTricks.map((t) => t.id)).toEqual(['arena-relic-wall']);
    expect(related.get('arena-fc-relic-control')?.attachedTricks).toEqual([]);
    expect(related.get('arena-fc-boom')?.attachedTricks.map((t) => t.id)).toEqual(['arena-relic-wall']);
    expect(related.get('arena-forward-castle')?.attachedTricks.map((t) => t.id)).toEqual(['arena-relic-wall']);
  });

  it('assertMapTacticsIntegrity 拦截悬空框架、自引用、未知文明、重叠加不可用与 // 协议跳转', () => {
    const dangling = structuredClone(catalog);
    dangling.maps.arena!.tactics.find((t) => t.tier === 'trick')!.countersFrameworks = ['no-such-framework'];
    expect(() => assertMapTacticsIntegrity(dangling)).toThrow(/无效框架/);

    const selfRef = structuredClone(catalog);
    selfRef.maps.arena!.tactics.find((t) => t.tier === 'trick')!.attachesToFrameworks = ['arena-relic-wall'];
    expect(() => assertMapTacticsIntegrity(selfRef)).toThrow(/自引用/);

    const unknownCiv = structuredClone(catalog);
    unknownCiv.maps.arena!.tactics[0]!.targetCivs.push({ civ: 'Atlanteans', reason: '不存在文明' });
    expect(() => assertMapTacticsIntegrity(unknownCiv)).toThrow(/未知针对文明/);

    const overlap = structuredClone(catalog);
    overlap.maps.arena!.tactics.find((t) => t.id === 'arena-relic-wall')!.applicableCivs.push({ civ: 'Goths', reason: '冲突' });
    expect(() => assertMapTacticsIntegrity(overlap)).toThrow(/重叠/);

    const protoRel = structuredClone(catalog);
    protoRel.maps.arena!.tactics[0]!.tools[0]!.to = '//evil.example/path';
    expect(() => assertMapTacticsIntegrity(protoRel)).toThrow(/不安全工具链接/);
  });
});

describe('Issue 1571 DE 188329 科技树、实体与站内链接真实性校验', () => {
  it('全部地图、文明、单位、建筑、科技 ID 真实存在且科技树双校无越界', () => {
    for (const [mapKey, collection] of Object.entries(catalog.maps)) {
      expect(validMapIds.has(mapKey), mapKey).toBe(true);
      expect(hasMapTactics(mapKey), mapKey).toBe(true);
      for (const tactic of collection.tactics) {
        for (const id of tactic.entities.unitIds) expect(CORE.unitById[id], `${tactic.id}:u${id}`).toBeDefined();
        for (const id of tactic.entities.buildingIds) expect(CORE.buildingById[id], `${tactic.id}:b${id}`).toBeDefined();
        for (const id of tactic.entities.techIds) expect(CORE.techById[id], `${tactic.id}:t${id}`).toBeDefined();

        for (const item of tactic.applicableCivs) {
          expect(validCivNames.has(item.civ), item.civ).toBe(true);
          const status = civStatus(trees, item.civ);
          for (const unitId of item.boundUnits ?? []) {
            expect(CORE.unitById[unitId]?.civs.includes(item.civ), `${tactic.id}/${item.civ}/u${unitId}`).toBe(true);
            expect(Boolean(status[`u${unitId}`]), `trees ${tactic.id}/${item.civ}/u${unitId}`).toBe(true);
          }
          for (const techId of item.boundTechs ?? []) {
            expect(CORE.techById[techId]?.civs.includes(item.civ), `${tactic.id}/${item.civ}/t${techId}`).toBe(true);
            expect(Boolean(status[`t${techId}`]), `trees ${tactic.id}/${item.civ}/t${techId}`).toBe(true);
          }
          for (const bldgId of item.boundBuildings ?? []) {
            expect(CORE.buildingById[bldgId]?.civs.includes(item.civ), `${tactic.id}/${item.civ}/b${bldgId}`).toBe(true);
          }
          for (const unitId of item.missingNote?.unitIds ?? []) {
            expect(CORE.unitById[unitId]?.civs.includes(item.civ), `miss ${tactic.id}/${item.civ}/u${unitId}`).toBe(false);
            expect(Boolean(status[`u${unitId}`]), `miss trees ${tactic.id}/${item.civ}/u${unitId}`).toBe(false);
          }
          for (const techId of item.missingNote?.techIds ?? []) {
            expect(CORE.techById[techId]?.civs.includes(item.civ), `miss ${tactic.id}/${item.civ}/t${techId}`).toBe(false);
            expect(Boolean(status[`t${techId}`]), `miss trees ${tactic.id}/${item.civ}/t${techId}`).toBe(false);
          }
          for (const bldgId of item.missingNote?.buildingIds ?? []) {
            expect(CORE.buildingById[bldgId]?.civs.includes(item.civ), `miss ${tactic.id}/${item.civ}/b${bldgId}`).toBe(false);
          }
        }
        for (const item of tactic.targetCivs) {
          expect(validCivNames.has(item.civ), item.civ).toBe(true);
        }
        if (tactic.unavailableCivs?.missingBuildingIds?.length) {
          for (const bldgId of tactic.unavailableCivs.missingBuildingIds) {
            const lacking = civs
              .filter((c) => !CORE.buildingById[bldgId]?.civs.includes(c.en))
              .map((c) => c.en)
              .sort();
            expect([...tactic.unavailableCivs.civs].sort()).toEqual(lacking);
          }
        }
      }
    }
  });

  it('锁定全部高价值勘误与数据精度断言', () => {
    const byId = new Map(arena.tactics.map((t) => [t.id, t] as const));

    const relicCtrl = byId.get('arena-fc-relic-control')!;
    const aztecs = relicCtrl.applicableCivs.find((c) => c.civ === 'Aztecs')!;
    expect(aztecs.boundUnits).toEqual(expect.arrayContaining([751, 753]));
    expect(aztecs.boundUnits).not.toContain(546);
    expect(aztecs.missingNote?.unitIds).toContain(546);
    expect(aztecs.missingNote?.techIds).toContain(435);
    expect(relicCtrl.applicableCivs.find((c) => c.civ === 'Armenians')?.boundBuildings).toContain(1806);
    expect(relicCtrl.applicableCivs.find((c) => c.civ === 'Armenians')?.missingNote?.buildingIds).toContain(104);
    expect(relicCtrl.applicableCivs.find((c) => c.civ === 'Poles')?.missingNote?.techIds).toContain(319);
    expect(relicCtrl.applicableCivs.find((c) => c.civ === 'Burgundians')?.missingNote?.techIds).toContain(435);

    const fastImp = byId.get('arena-fast-imperial')!;
    expect(fastImp.entities.techIds).toContain(103);
    expect(fastImp.entities.buildingIds).not.toContain(103);
    const malay = fastImp.applicableCivs.find((c) => c.civ === 'Malay')!;
    expect(malay.boundUnits).toEqual(expect.arrayContaining([36, 331, 492]));
    expect(malay.boundUnits).not.toContain(5);
    expect(malay.missingNote?.unitIds).toContain(5);
    const turks = fastImp.applicableCivs.find((c) => c.civ === 'Turks')!;
    expect(turks.missingNote?.techIds).toContain(230);
    expect(turks.missingNote?.unitIds).toContain(492);

    const smush = byId.get('arena-castle-smush')!;
    expect(smush.applicableCivs.find((c) => c.civ === 'Bengalis')?.boundUnits).toContain(1744);
    expect(smush.applicableCivs.find((c) => c.civ === 'Bengalis')?.missingNote?.unitIds).toContain(1258);
    const slavs = smush.applicableCivs.find((c) => c.civ === 'Slavs')!;
    expect(slavs.missingNote?.techIds).toContain(252);
    expect(slavs.reason).toContain('攻城武器厂单位费用 -15%');

    const feudal = byId.get('arena-feudal-breach')!;
    const siciliansFeudal = feudal.applicableCivs.find((c) => c.civ === 'Sicilians')!;
    expect(siciliansFeudal.boundBuildings).toContain(1665);
    expect(siciliansFeudal.missingNote?.buildingIds).toContain(79);
    expect(JSON.stringify(feudal)).not.toContain('射箭槽');
    // Issue 1630：锁定库曼封建攻城锤拆石墙适用理由的「破墙」口径，防止回退为「破门」
    const cumansFeudal = feudal.applicableCivs.find((c) => c.civ === 'Cumans')!;
    expect(cumansFeudal.reason).toContain('破墙');
    expect(cumansFeudal.reason).not.toContain('破门');
    // Issue 1629：封建破墙深链显式传 bage=2，城堡围圣物深链默认城堡且提示条转为 info 态
    expect(feudal.tools[0]).toEqual({ label: '前往攻城拆建筑（1 台攻城锤拆封建石墙）', to: '/siege?unit=1258&n=1&bldg=117&bage=2' });

    const relicWall = byId.get('arena-relic-wall')!;
    expect([...(relicWall.unavailableCivs?.civs ?? [])].sort()).toEqual(['Cumans', 'Goths']);
    const incas = relicWall.applicableCivs.find((c) => c.civ === 'Incas')!;
    expect(incas.reason).toContain('4.25 石/格');
    expect(incas.reason).toContain('85 石');
    expect(relicWall.callout?.tone).toBe('info');
    expect(relicWall.callout?.title).toBe('石墙时代血量与站内攻城工具口径');
    expect(relicWall.callout?.bullets[2]).toContain('已默认按城堡 1800 HP 结算城堡攻城器拆石墙');
    expect(relicWall.callout?.bullets[2]).not.toContain('当前默认按封建基础 1080 HP');
    expect(relicWall.tools[0]).toEqual({ label: '前往攻城拆建筑（1 台攻城锤拆城堡石墙）', to: '/siege?unit=1258&n=1&bldg=117' });
  });

  it('全部站内工具链接命中 pageRegistry、buildOrders 与 decodeSiege 且不含脆弱长参', () => {
    for (const collection of Object.values(catalog.maps)) {
      for (const tactic of collection.tactics) {
        for (const tool of tactic.tools) {
          const [pathname, query = ''] = tool.to.split('?');
          expect(pathname).toBeTruthy();
          expect(tool.to.startsWith('/construction?')).toBe(false);
          expect(tool.to.startsWith('/relic-income?')).toBe(false);
          if (pathname!.startsWith('/civ/')) {
            expect(validCivNames.has(pathname!.slice('/civ/'.length))).toBe(true);
          } else {
            expect(staticRoutes.has(pathname!), tool.to).toBe(true);
          }
          if (pathname === '/builds' && query) {
            const bo = new URLSearchParams(query).get('bo');
            expect(bo && buildOrderIds.has(bo), tool.to).toBe(true);
          }
          if (pathname === '/siege' && query) {
            const sp = new URLSearchParams(query);
            const decoded = decodeSiege(`?${query}`, { units: CORE.units, buildings: CORE.buildings, techs: CORE.techs, trees });
            if (sp.has('unit')) expect(decoded.unit).toBe(Number(sp.get('unit')));
            if (sp.has('n')) expect(decoded.n).toBe(Number(sp.get('n')));
            if (sp.has('bldg')) expect(decoded.bldg).toBe(Number(sp.get('bldg')));
            if (sp.has('bage')) expect(decoded.bage).toBe(Number(sp.get('bage')));
          }
        }
      }
    }
  });
});

describe('Issue 1571 筛选、空态诊断、跳链放宽、URL 编解码与懒加载', () => {
  it('多维筛选与哥特不可用空态诊断精确', () => {
    const lithCounter = filterMapTactics(arena.tactics, { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Lithuanians', role: 'counter' });
    expect(lithCounter.items.map((t) => t.id)).toEqual(['arena-relic-wall']);
    expect(lithCounter.emptyDiagnosis).toBeNull();

    const sicSelf = filterMapTactics(arena.tactics, { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Sicilians', role: 'self' });
    expect(sicSelf.items.map((t) => t.id)).toEqual(['arena-forward-castle', 'arena-feudal-breach', 'arena-relic-wall']);

    const gothTrick = filterMapTactics(arena.tactics, { civ: 'Goths', role: 'self', tier: 'trick', age: 'all' });
    expect(gothTrick.items).toEqual([]);
    expect(gothTrick.emptyDiagnosis).toMatchObject({ kind: 'unavailable', civ: 'Goths', reason: '全站仅此 2 国无石墙' });
  });

  it('URL 解码/编码往返、省略默认值、静默规范化 civ 大小写并按地图能力标记非法参数', () => {
    const clean = decodeMapTacticsQuery(new URLSearchParams('map=arena'));
    expect(clean).toEqual({ filters: DEFAULT_MAP_TACTICS_FILTERS, hadInvalidParam: false, needsCanonicalSync: false });

    const valid = decodeMapTacticsQuery(new URLSearchParams('map=arena&civ=Lithuanians&role=counter&tier=trick&age=feudal'));
    expect(valid.hadInvalidParam).toBe(false);
    expect(valid.needsCanonicalSync).toBe(false);
    expect(valid.filters).toEqual({ civ: 'Lithuanians', role: 'counter', tier: 'trick', age: 'feudal' });

    const lowerArena = decodeMapTacticsQuery(new URLSearchParams('map=arena&civ=muisca'));
    expect(lowerArena).toEqual({
      filters: { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Muisca' },
      hadInvalidParam: false,
      needsCanonicalSync: true,
    });

    const lowerCombo = decodeMapTacticsQuery(new URLSearchParams('map=arena&civ=lithuanians&role=counter'));
    expect(lowerCombo).toEqual({
      filters: { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Lithuanians', role: 'counter' },
      hadInvalidParam: false,
      needsCanonicalSync: true,
    });

    const lowerNomad = decodeMapTacticsQuery(new URLSearchParams('map=nomad&civ=vietnamese'), { hasTactics: false });
    expect(lowerNomad).toEqual({
      filters: { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Vietnamese' },
      hadInvalidParam: false,
      needsCanonicalSync: true,
    });

    const nomadBadRole = decodeMapTacticsQuery(new URLSearchParams('map=nomad&civ=Vietnamese&role=self'), { hasTactics: false });
    expect(nomadBadRole).toEqual({
      filters: { ...DEFAULT_MAP_TACTICS_FILTERS, civ: 'Vietnamese' },
      hadInvalidParam: true,
      needsCanonicalSync: false,
    });

    const nomadBadTierAge = decodeMapTacticsQuery(new URLSearchParams('map=nomad&tier=trick&age=castle'), { hasTactics: false });
    expect(nomadBadTierAge.hadInvalidParam).toBe(true);
    expect(nomadBadTierAge.filters).toEqual(DEFAULT_MAP_TACTICS_FILTERS);

    const encoded = encodeMapTacticsQuery(new URLSearchParams('map=arena'), valid.filters, 'arena');
    expect(encoded.toString()).toBe('map=arena&civ=Lithuanians&role=counter&tier=trick&age=feudal');

    const cleared = encodeMapTacticsQuery(encoded, DEFAULT_MAP_TACTICS_FILTERS, 'arena');
    expect(cleared.toString()).toBe('map=arena');

    const orphanRole = decodeMapTacticsQuery(new URLSearchParams('map=arena&role=self'));
    expect(orphanRole.hadInvalidParam).toBe(true);
    expect(orphanRole.filters.role).toBe('all');

    const badCiv = decodeMapTacticsQuery(new URLSearchParams('map=arena&civ=NoSuchCiv&role=bad'));
    expect(badCiv.hadInvalidParam).toBe(true);
    expect(badCiv.filters).toEqual(DEFAULT_MAP_TACTICS_FILTERS);

    const dupParam = decodeMapTacticsQuery(new URLSearchParams('map=arena&tier=trick&tier=framework'));
    expect(dupParam.hadInvalidParam).toBe(true);
    expect(dupParam.filters.tier).toBe('all');
  });

  it('双向跳链自动放宽冲突的层级、时代或视角筛选', () => {
    const fwRelic = arena.tactics.find((t) => t.id === 'arena-fc-relic-control')!;
    const res1 = resolveJumpFilters(fwRelic, { civ: '', role: 'all', tier: 'trick', age: 'feudal' });
    expect(res1.nextFilters).toEqual({ civ: '', role: 'all', tier: 'all', age: 'all' });
    expect(res1.relaxedLabels).toEqual(['战术层级', '时代窗口']);

    const res2 = resolveJumpFilters(fwRelic, { civ: 'Lithuanians', role: 'counter', tier: 'all', age: 'all' });
    expect(res2.nextFilters).toEqual({ civ: 'Lithuanians', role: 'all', tier: 'all', age: 'all' });
    expect(res2.relaxedLabels).toEqual(['攻防视角']);
  });

  it('loadMapTactics 按图独立缓存、失败重试只影响当前图，并拒绝错片/坏 JSON', async () => {
    const goodArena = structuredClone(shards.arena);
    const goodArabia = structuredClone(shards.arabia);
    const wrongShard = structuredClone(shards.arena);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ broken: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => goodArena })
      .mockResolvedValueOnce({ ok: true, json: async () => goodArabia })
      .mockResolvedValueOnce({ ok: true, json: async () => wrongShard });
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadMapTactics('arena')).rejects.toThrow(/读取失败/);
    await expect(loadMapTactics('arena')).rejects.toThrow(/校验失败/);
    const arena1 = await loadMapTactics('arena');
    const arena2 = await loadMapTactics('arena');
    expect(arena2).toBe(arena1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const arabia1 = await loadMapTactics('arabia');
    expect(arabia1.maps.arabia?.tactics).toHaveLength(6);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await expect(loadMapTactics('arabia', true)).rejects.toThrow(/不匹配/);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    resetMapTacticsCache('arena');
    await expect(loadMapTactics('wolf-hill')).rejects.toThrow(/未知地图战术库分片/);
  });

  it('Maps SSR 按能力渲染四图专题壳与 CTA，wolf-hill/islands 保持无专题负对照', () => {
    const arenaHtml = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/maps?map=arena'] }, createElement(Maps)));
    expect(arenaHtml).toContain('入门示例文明');
    expect(arenaHtml).toContain('竞技场战术与专属机制');
    expect(arenaHtml).toContain('正在加载竞技场战术与专属机制…');
    expect(arenaHtml).toContain('直达战术与机制');
    expect(arenaHtml).toContain('7 条');
    expect(arenaHtml).toContain('3 项');

    const arabiaHtml = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/maps?map=arabia'] }, createElement(Maps)));
    expect(arabiaHtml).toContain('入门示例文明');
    expect(arabiaHtml).toContain('阿拉伯半岛战术与专属机制');
    expect(arabiaHtml).toContain('正在加载阿拉伯半岛战术与专属机制…');
    expect(arabiaHtml).toContain('直达战术与机制');
    expect(arabiaHtml).toContain('6 条');
    expect(arabiaHtml).toContain('4 项');

    const nomadHtml = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/maps?map=nomad'] }, createElement(Maps)));
    expect(nomadHtml).toContain('游牧战术与专属机制');
    expect(nomadHtml).toContain('正在加载游牧战术与专属机制…');
    expect(nomadHtml).toContain('直达战术与机制');
    expect(nomadHtml).toContain('5 条');
    expect(nomadHtml).toContain('6 项');

    const bfHtml = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/maps?map=black-forest'] }, createElement(Maps)));
    expect(bfHtml).toContain('黑森林战术库');
    expect(bfHtml).toContain('正在加载黑森林战术库…');
    expect(bfHtml).toContain('直达战术库');
    expect(bfHtml).toContain('5 条');
    expect(bfHtml).not.toContain('文明专属机制');

    for (const mapId of ['wolf-hill', 'islands']) {
      const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/maps?map=${mapId}`] }, createElement(Maps)));
      expect(html).not.toContain('id="map-tactics"');
      expect(html).not.toContain('map-detail-jump');
      expect(html).not.toContain('直达战术');
    }
  });

  it('Issue 1633 / 1649 静态战术与专属机制索引双向一致、防原型链污染并补登 PROFILES.maps', () => {
    expect(Object.keys(MAP_TACTICS_COUNTS).sort()).toEqual(Object.keys(catalog.maps).sort());
    for (const [mapKey, collection] of Object.entries(catalog.maps)) {
      expect(MAP_TACTICS_COUNTS[mapKey]).toBe(collection.tactics.length);
      expect(getMapTacticsCount(mapKey)).toBe(collection.tactics.length);
      expect(hasMapTactics(mapKey)).toBe(true);
    }
    expect(MAP_CIV_MECHANICS.arena?.map((item) => item.civEn)).toEqual([...ARENA_CASTLE_CIVS]);
    expect(MAP_CIV_MECHANICS.arabia?.map((item) => item.civEn)).toEqual(['Khmer', 'Mongols', 'Chinese', 'Lithuanians']);
    expect(MAP_CIV_MECHANICS.nomad?.map((item) => item.civEn)).toEqual([NOMAD_REVEAL_CIV, 'Persians', 'Malians', 'Spanish', 'Sicilians', 'Huns']);
    expect(getMapCivMechanicsCount('arena')).toBe(3);
    expect(getMapCivMechanicsCount('arabia')).toBe(4);
    expect(getMapCivMechanicsCount('nomad')).toBe(6);
    expect(hasMapCivMechanics('nomad')).toBe(true);
    expect(hasMapCivContent('nomad')).toBe(true);
    expect(hasMapTactics('nomad')).toBe(true);
    expect(hasMapTactics('black-forest')).toBe(true);
    expect(hasMapCivMechanics('black-forest')).toBe(false);
    expect(getCivMapMechanicLinks('Muisca')).toEqual([{ id: 'civ-tool-map-arena', to: '/maps?map=arena&civ=Muisca', label: '竞技场收支' }]);
    expect(getCivMapMechanicLinks('Vietnamese')).toEqual([{ id: 'civ-tool-map-nomad', to: '/maps?map=nomad&civ=Vietnamese', label: '游牧机制' }]);
    expect(getCivMapMechanicLinks('Franks')).toEqual([]);

    for (const bad of ['wolf-hill', 'toString', 'constructor', '__proto__']) {
      expect(getMapTacticsCount(bad)).toBe(0);
      expect(hasMapTactics(bad)).toBe(false);
      expect(getMapCivMechanics(bad)).toEqual([]);
      expect(getMapCivMechanicsCount(bad)).toBe(0);
      expect(hasMapCivMechanics(bad)).toBe(false);
      expect(hasMapCivContent(bad)).toBe(false);
    }

    const plan = planChanges([{ path: 'src/features/maps/Maps.tsx', before: '', after: 'changed' }]);
    expect(plan.unit).toEqual(
      expect.arrayContaining(['tests/unit/mapTactics1571.test.ts', 'tests/unit/arenaCastleGold757.test.ts', 'tests/unit/nomadReveal758.test.ts']),
    );
    expect(plan.e2e).toEqual(
      expect.arrayContaining([
        'tests/e2e/mapTactics1571.spec.ts',
        'tests/e2e/arenaCastleGold757.spec.ts',
        'tests/e2e/nomadReveal758.spec.ts',
        'tests/e2e/mapCivMechanics1649.spec.ts',
      ]),
    );
  });
});
