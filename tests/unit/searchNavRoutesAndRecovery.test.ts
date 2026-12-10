/**
 * Consolidated search, pinyin & build-order aliases, pageRegistry/route retirement & suggestions,
 * simRoute/sharePage URLs, cross-deploy chunk recovery, platform, qtyStepper, AgePicker & atmosphere art tests
 * (#36 / #162 / #286 / #287 / #290 / #291 / #549 / #601 / #891 / #1281 / #1753 / #1771 / #1772 / #1790 / #1942).
 */
import { readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civByEn, civs } from '../../src/data';
import { TECH_AKA, UNIT_ALIASES } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { allCivBonuses } from '../../src/domain/civBonus';
import { collapse } from '../../src/domain/family';
import { TYPE_ZH } from '../../src/domain/ratings';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  CHUNK_RELOAD_WINDOW_MS,
  clearChunkReloadMarker,
  decideChunkReload,
  extractEntryModuleScriptSrc,
  formatErrorDetail,
  isChunkLoadError,
  isCrossDeployEntryHtml,
  normalizeEntryScriptUrl,
  normalizeHashPath,
  readChunkReloadState,
  type ReloadStorageLike,
} from '../../src/domain/chunkRecovery';
import { isApplePlatform, searchShortcutLabel } from '../../src/domain/platform';
import { canStepQuantity, parseStrictDecimal, stepQuantity } from '../../src/domain/qtyStepper';
import { suggestRoutes } from '../../src/domain/routeSuggestions';
import {
  BONUS_INLINE_LIMIT,
  norm,
  PY_RESERVE,
  score,
  search,
  searchGrouped,
  SIEGE_SEARCH_RAM_UNIT_ID,
  TIER,
  withSearchPy,
  type SearchItem,
} from '../../src/domain/search';
import { canonicalMetaKey, pageKey, sharePageUrl } from '../../src/domain/sharePage';
import { decideSimCanonical, parseUnitPath, routeWithQueryCiv, unitHashLocation, unitPath } from '../../src/domain/simRoute';
import { hasEntryPlacement, LAZY_COMPONENTS, PAGES, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';
import { ALL, HOME_GROUPS, navPlacement } from '../../src/shared/nav/sections';
import { buildAgeOptions } from '../../src/shared/ui/AgePicker';
import { buildingAtmosphereArt, techAtmosphereArt, unitAtmosphereArt } from '../../src/shared/utils/atmosphereArt';
import {
  installPreloadErrorRecovery,
  isMarkedPreloadError,
  markPreloadError,
  probeCrossDeployEntry,
  tryRecoverCrossDeployChunkError,
} from '../../src/shared/utils/chunkRecoveryBrowser';

function memStorage(): ReloadStorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

describe('Search scoring, pinyin, aliases & route registry / retirement (#36 / #162 / #290 / #891 / #1753 / #1771 / #1772)', () => {
  it('enforces search tier ranking, build aliases, active/retired routes & URL canonicalizers', () => {
    const sample: SearchItem[] = [
      { kind: 'unit', id: '569', zh: '游侠', en: 'Paladin', href: '/unit/569', sub: '', py: 'youxia', pyi: 'yx', aliases: ['圣骑士'] },
      { kind: 'unit', id: '38', zh: '骑士', en: 'Knight', href: '/unit/38', sub: '', py: 'qishi', pyi: 'qs' },
      { kind: 'page', id: 'sandbox', zh: '沙盘', en: 'Sandbox', href: '/sandbox', sub: '', aliases: ['开局流程', '推演'] },
    ];
    expect([norm('  Paladin '), TIER.exact > TIER.alias]).toEqual(['paladin', true]);
    expect(score(sample[0]!, '游侠')).toBeGreaterThan(score(sample[0]!, 'yx'));
    expect(search(sample, '圣骑士')[0]?.id).toBe('569');
    expect(search(sample, 'yx')[0]?.id).toBe('569');
    expect(PAGES.find((p) => p.key === 'sandbox')?.searchAliases).toEqual(expect.arrayContaining(['开局流程', '推演']));

    // Registry invariants & retired routes redirected to '/' (#891 / #1753 / #1771 / #1772)
    for (const key of ['events', 'players', 'player-detail']) {
      expect(PAGES.find((p) => p.key === key), key).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
    }
    expect([...LAZY_COMPONENTS]).not.toContain('Events');
    expect([...LAZY_COMPONENTS]).not.toContain('TeamBonuses');
    expect([
      LAZY_COMPONENTS.length > 5,
      SECTION_GROUPS.length > 0,
      ALL.length > 0,
      HOME_GROUPS.length > 0,
      hasEntryPlacement(PAGES[0]!),
      navPlacement('/civs') !== null,
    ]).toEqual([true, true, true, true, true, true]);
    expect(suggestRoutes('/civz', PAGES.map((p) => ({ path: p.path, label: p.label ?? p.key }))).length).toBeGreaterThan(0);

    // pageMeta & simRoute canonical helpers
    expect([
      pageKey('/unit/569', '?civ=Franks'),
      canonicalMetaKey('/unit/:id', '/unit/569', ''),
      sharePageUrl('/unit/569', '?civ=Franks', 'https://example.test/aoe2/'),
    ]).toEqual(['/unit/569', '/unit/569', 'https://example.test/aoe2/unit/569/?civ=Franks']);
    const r = parseUnitPath(unitPath(569, 'Franks', 4, [435]))!;
    expect(routeWithQueryCiv(r, 'Britons', ['Franks', 'Britons']).civ).toBe('Franks');
    expect(unitHashLocation('#/unit/569?civ=Franks')).toEqual({ pathname: '/unit/569', search: '?civ=Franks' });
    expect(decideSimCanonical('/unit/569/Franks/4/435', r, { civ: 'Franks', age: 4, ids: [435] }).kind).toBe('keep');
  });
});

function buildFullSearchIndex(): SearchItem[] {
  const items: SearchItem[] = ALL.filter((s) => !s.status).map((s) => ({
    kind: 'page',
    id: s.key,
    zh: s.label,
    en: s.en,
    href: s.path,
    sub: s.searchSub ?? s.desc,
    aliases: s.searchAliases ? [...s.searchAliases] : undefined,
    badge: s.lane === 'wiki' ? '百科' : '工具',
  }));
  const searchEntries: SearchItem[] = PAGES.filter((page) => page.searchEntry).map((page) => ({
    kind: 'page',
    id: page.key,
    zh: page.label!,
    en: page.en!,
    href: page.path,
    sub: page.desc!,
    aliases: page.searchAliases ? [...page.searchAliases] : undefined,
    badge: '子页',
  }));
  civs.forEach((c) =>
    items.push({
      kind: 'civ',
      id: c.en,
      zh: c.zh,
      en: c.en,
      href: `/civ/${c.en}`,
      sub: c.ty.map((t) => TYPE_ZH[t]).join(' / '),
      py: c.py,
      pyi: c.pyi,
    }),
  );
  collapse(CORE.units, CORE.fam).forEach(({ u, elite }) =>
    items.push({
      kind: 'unit',
      id: String(u.id),
      zh: u.zh,
      en: u.en,
      href: `/unit/${u.id}`,
      sub: elite ? `${u.bz} · 含精锐` : u.bz,
      alt: elite ? [elite.zh, elite.en.toLowerCase()] : undefined,
      aliases: UNIT_ALIASES[u.id],
      keywords: [...new Set([...u.armc, ...(elite?.armc ?? [])].map(([name]) => name).filter((name) => !/^类别\d+$/.test(name)))],
      py: u.py,
      pyi: u.pyi,
      altPy: elite ? [{ py: elite.py, pyi: elite.pyi }] : undefined,
    }),
  );
  CORE.techs.forEach((t) =>
    items.push({
      kind: 'tech',
      id: String(t.id),
      zh: t.zh,
      en: t.en,
      href: `/tech/${t.id}`,
      sub: t.bz,
      alt: TECH_AKA[t.id],
      py: t.py,
      pyi: t.pyi,
    }),
  );
  CORE.buildings.forEach((b) =>
    items.push({
      kind: 'building',
      id: String(b.id),
      zh: b.zh,
      en: b.en,
      href: `/building/${b.id}`,
      sub: '建筑',
      py: b.py,
      pyi: b.pyi,
    }),
  );
  allCivBonuses(civs).forEach((b) =>
    items.push({
      kind: 'bonus',
      id: b.id,
      zh: b.zh,
      en: b.en,
      href: `/civ/${b.civ}/bonus/${b.idx}`,
      sub: `${civByEn(b.civ)!.zh} · ${b.team ? '团队加成' : '文明加成'}`,
      alt: [civByEn(b.civ)!.zh + b.zh],
    }),
  );
  return [...items, ...searchEntries].map(withSearchPy);
}

describe('Grouped global search: unique groups, dynamic order, primary priority & bonusMore (#2057)', () => {
  const fullIndex = buildFullSearchIndex();

  it('produces unique group keys, dynamic pages/entities order, bonuses always last, and omits empty groups', () => {
    expect(searchGrouped(fullIndex, '')).toEqual({ groups: [], bonusMore: null });
    expect(searchGrouped(fullIndex, 'zzzzzz-not-found')).toEqual({ groups: [], bonusMore: null });

    for (const q of ['建筑', '攻城', '冲车', '开局', '科技', '圣物', '经济']) {
      const res = searchGrouped(fullIndex, q);
      const keys = res.groups.map((g) => g.key);
      expect(new Set(keys).size, q).toBe(keys.length);
      expect(keys[0], q).toBe('pages');
      if (keys.includes('bonuses')) expect(keys.at(-1), q).toBe('bonuses');
    }

    for (const q of ['市场', '城堡', '伐木']) {
      const res = searchGrouped(fullIndex, q);
      const keys = res.groups.map((g) => g.key);
      expect(new Set(keys).size, q).toBe(keys.length);
      expect(keys[0], q).toBe('entities');
      expect(keys, q).toContain('pages');
      expect(keys.at(-1), q).toBe('bonuses');
    }

    // Entities rank before bonuses for knight / archer / persians
    const knight = searchGrouped(fullIndex, '骑士');
    expect(knight.groups.map((g) => g.key)).toEqual(['entities', 'bonuses']);
    const knightNames = knight.groups[0]!.items.map((x) => x.zh);
    expect(knightNames).toEqual(expect.arrayContaining(['骑士', '骑士精神', '条顿骑士', '重装骑士', '游侠']));
    expect(knight.bonusMore).toBeNull();
  });

  it('prioritizes primary items up to limit, caps inline bonuses at BONUS_INLINE_LIMIT, handles 0/N overflow and pure-bonus queries', () => {
    for (const q of ['建筑', '城堡', '攻城', '科技']) {
      const res = searchGrouped(fullIndex, q);
      const primaryCount = res.groups.filter((g) => g.key !== 'bonuses').reduce((sum, g) => sum + g.items.length, 0);
      const bonusGroup = res.groups.find((g) => g.key === 'bonuses')!;
      expect(bonusGroup.items.length, q).toBeLessThanOrEqual(Math.min(30 - primaryCount, BONUS_INLINE_LIMIT));
      expect(bonusGroup.shown, q).toBe(bonusGroup.items.length);
      expect(bonusGroup.total, q).toBeGreaterThan(bonusGroup.shown);
      expect(res.bonusMore, q).toEqual({
        href: `/bonuses?q=${encodeURIComponent(q)}`,
        total: bonusGroup.total,
        shown: bonusGroup.shown,
        query: q,
        queryFiltered: true,
      });
    }

    // Primary fills all 30 slots: bonuses group still appears with items=[] and bonusMore (shown=0, total>0)
    for (const q of ['步兵', '骑兵']) {
      const res = searchGrouped(fullIndex, q);
      const entities = res.groups.find((g) => g.key === 'entities')!;
      const bonuses = res.groups.find((g) => g.key === 'bonuses')!;
      expect(entities.shown, q).toBe(30);
      expect(entities.total, q).toBeGreaterThan(30);
      expect(bonuses.items, q).toEqual([]);
      expect(bonuses.shown, q).toBe(0);
      expect(bonuses.total, q).toBeGreaterThan(0);
      expect(res.bonusMore, q).toMatchObject({
        href: `/bonuses?q=${encodeURIComponent(q)}`,
        shown: 0,
        total: bonuses.total,
        query: q,
        queryFiltered: true,
      });
    }

    // Pure bonus queries unlock full limit (up to 30) instead of BONUS_INLINE_LIMIT
    for (const q of ['食物', '升级', '视野']) {
      const res = searchGrouped(fullIndex, q);
      expect(res.groups.map((g) => g.key), q).toEqual(['bonuses']);
      expect(res.groups[0]!.items.length, q).toBeGreaterThan(BONUS_INLINE_LIMIT);
      expect(res.groups[0]!.items.length, q).toBeLessThanOrEqual(30);
      expect(res.groups[0]!.shown, q).toBe(res.groups[0]!.total);
      expect(res.bonusMore, q).toBeNull();
    }
  });

  it('preserves PY_RESERVE in both primary and pure-bonus pools, handles pure-pinyin bonusMore fallback, and keeps siege ram href', () => {
    // Primary pool PY_RESERVE
    const primaryPool: SearchItem[] = [
      ...Array.from({ length: 32 }, (_, i) => ({
        kind: 'unit' as const,
        id: `u-txt-${i}`,
        zh: `单位${i}`,
        en: `abUnit${i}`,
        href: `/unit/${i}`,
        sub: '',
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        kind: 'unit' as const,
        id: `u-py-${i}`,
        zh: `拼音单位${i}`,
        en: `other${i}`,
        href: `/unit/100${i}`,
        sub: '',
        py: `abpy${i}`,
      })),
    ];
    const primaryRes = searchGrouped(primaryPool, 'ab', 30);
    const primaryPyHits = primaryRes.groups[0]!.items.filter((x) => x.id.startsWith('u-py-'));
    expect(primaryPyHits.length).toBe(PY_RESERVE);

    // Pure bonus pool PY_RESERVE
    const bonusPool: SearchItem[] = [
      ...Array.from({ length: 32 }, (_, i) => ({
        kind: 'bonus' as const,
        id: `b-txt-${i}`,
        zh: `加成${i}`,
        en: `abBonus${i}`,
        href: `/civ/Britons/bonus/${i}`,
        sub: '不列颠 · 文明加成',
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        kind: 'bonus' as const,
        id: `b-py-${i}`,
        zh: `拼音加成${i}`,
        en: `other${i}`,
        href: `/civ/Franks/bonus/${i}`,
        sub: '法兰克 · 文明加成',
        py: `abpy${i}`,
      })),
    ];
    const bonusRes = searchGrouped(bonusPool, 'ab', 30);
    expect(bonusRes.groups[0]!.items.length).toBe(30);
    expect(bonusRes.groups[0]!.items.filter((x) => x.id.startsWith('b-py-')).length).toBe(PY_RESERVE);
    expect(bonusRes.bonusMore).toMatchObject({ href: '/bonuses?q=ab', queryFiltered: true, shown: 30, total: 40 });

    // Pure pinyin truncation on real data ("gong") falls back to /bonuses without ?q=
    const gong = searchGrouped(fullIndex, 'gong');
    expect(gong.bonusMore).not.toBeNull();
    expect(gong.bonusMore!.queryFiltered).toBe(false);
    expect(gong.bonusMore!.href).toBe('/bonuses');

    // Backward-compatible search() flattens searchGrouped() and preserves #554 siege ram href
    const ramFlat = search(fullIndex, '冲车');
    const ramGrouped = searchGrouped(fullIndex, '冲车');
    expect(ramFlat).toEqual(ramGrouped.groups.flatMap((g) => g.items));
    expect(ramFlat.find((x) => x.kind === 'page' && x.id === 'siege')?.href).toBe(`/siege?unit=${SIEGE_SEARCH_RAM_UNIT_ID}`);
  });
});

describe('Cross-deploy chunk recovery & browser preload recovery', () => {
  it('detects chunk errors, cross-deploy HTML changes, bounded reload window & preload recovery hooks', async () => {
    expect([CHUNK_RELOAD_STORAGE_KEY.length > 0, CHUNK_RELOAD_WINDOW_MS > 0]).toEqual([true, true]);
    expect([
      isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js')),
      isChunkLoadError(new Error('normal app error')),
      normalizeHashPath('#/unit/569?civ=Franks'),
      formatErrorDetail(new Error('boom')).includes('boom'),
    ]).toEqual([true, false, '#/unit/569?civ=Franks', true]);

    const html = '<html><head><script type="module" src="./assets/index-NEW.js"></script></head></html>';
    const src = extractEntryModuleScriptSrc(html);
    expect(src).toBe('./assets/index-NEW.js');
    expect(normalizeEntryScriptUrl(src, 'https://x.test/app/')).toBe('https://x.test/app/assets/index-NEW.js');
    expect(isCrossDeployEntryHtml(html, 'https://x.test/app/assets/index-OLD.js', 'https://x.test/app/')).toBe(true);
    expect(isCrossDeployEntryHtml(html, 'https://x.test/app/assets/index-NEW.js', 'https://x.test/app/')).toBe(false);

    const store = memStorage();
    const d1 = decideChunkReload(store, '#/duel', 1_000);
    expect(d1.shouldReload).toBe(true);
    expect(readChunkReloadState(store, '#/duel', 1_500)).toBe('already-retried');
    expect(decideChunkReload(store, '#/duel', 1_500).shouldReload).toBe(false);
    expect(clearChunkReloadMarker(store, '#/duel', 1_000 + CHUNK_RELOAD_WINDOW_MS + 1)).toBe(true);

    // Browser preload mark + cross-deploy probe
    const err = new Error('preload failed');
    markPreloadError(err);
    expect(isMarkedPreloadError(err)).toBe(true);
    const scriptEl = { getAttribute: () => './assets/index-OLD.js', src: 'https://x.test/app/assets/index-OLD.js' };
    const fakeDoc = {
      baseURI: 'https://x.test/app/',
      querySelector: () => scriptEl,
      querySelectorAll: () => [scriptEl],
    } as unknown as Document;
    const fetch200 = (async () => ({ ok: true, status: 200, text: async () => html })) as unknown as typeof fetch;
    const probe = await probeCrossDeployEntry({ doc: fakeDoc, fetchImpl: fetch200 });
    expect(probe).toBe('cross-deploy');
    let reloaded = false;
    const rec = await tryRecoverCrossDeployChunkError(err, {
      doc: fakeDoc,
      win: { location: { hash: '#/duel' } } as unknown as Window,
      getStorage: () => memStorage(),
      now: () => 10_000,
      fetchImpl: fetch200,
      reload: () => { reloaded = true; },
    });
    expect([rec.recovered, rec.reason, reloaded]).toEqual([true, 'reloaded', true]);

    const listeners: Array<(ev: unknown) => void> = [];
    const fakeWin = {
      addEventListener: (_t: string, fn: (ev: unknown) => void) => listeners.push(fn),
      removeEventListener: () => {},
    } as unknown as Window;
    const cleanup = installPreloadErrorRecovery(fakeWin);
    expect(listeners.length).toBeGreaterThan(0);
    cleanup();
  });
});

describe('Platform, qtyStepper, AgePicker options & atmosphere art (#1281 / #1790 / #1942)', () => {
  const expectArt = (actual: ReturnType<typeof unitAtmosphereArt>, file: string, objectPosition: string, mobileObjectPosition: string) => {
    expect(actual).toEqual({ file, width: 1280, height: 720, objectPosition, mobileObjectPosition });
  };

  it('validates platform shortcut labels, strict decimal stepper, age options & atmosphere art priority', () => {
    expect([
      isApplePlatform({ platform: 'MacIntel' }),
      isApplePlatform({ platform: 'Win32' }),
      searchShortcutLabel({ platform: 'MacIntel' }),
      searchShortcutLabel({ platform: 'Win32' }),
    ]).toEqual([true, false, expect.stringContaining('K'), expect.stringContaining('K')]);

    const bounds = { min: 1, max: 10, step: 1 };
    expect([
      parseStrictDecimal('3.5'),
      parseStrictDecimal('1e3'),
      canStepQuantity('1', -1, bounds),
      canStepQuantity('1', 1, bounds),
      stepQuantity('2', 1, bounds),
      stepQuantity('10', 1, bounds),
    ]).toEqual([3.5, null, false, true, '3', '10']);

    const opts = buildAgeOptions([2, 3, 4]);
    expect(opts.map((o) => o.age)).toEqual([2, 3, 4]);
    expect([
      unitAtmosphereArt(CORE.unitById[569]!).file.length > 0,
      buildingAtmosphereArt(CORE.buildingById[82]!).file.length > 0,
      techAtmosphereArt().file.length > 0,
    ]).toEqual([true, true, true]);
  });

  it('uses the long swordsman exclusive atmosphere only for unit 77 and keeps the infantry line fallback', () => {
    expectArt(unitAtmosphereArt(CORE.unitById[77]!), 'unit-77.webp', '56% 10%', '56% 12%');
    for (const id of [74, 75, 473, 567, 359]) {
      expectArt(unitAtmosphereArt(CORE.unitById[id]!), 'unit-infantry.webp', '66% 72%', '66% 78%');
    }
  });

  it('keeps exact generic unit, building and technology atmosphere files with desktop and mobile focal points', () => {
    for (const [id, file, objectPosition, mobileObjectPosition] of [
      [38, 'unit-cavalry.webp', '74% 28%', '76% 24%'],
      [8, 'unit-archer.webp', '68% 16%', '68% 18%'],
      [280, 'unit-siege.webp', '70% 56%', '70% 52%'],
      [442, 'unit-naval.webp', '74% 38%', '74% 36%'],
      [125, 'tech-research.webp', '68% 72%', '68% 70%'],
      [83, 'building-economy.webp', '66% 78%', '66% 80%'],
    ] as const) {
      expectArt(unitAtmosphereArt(CORE.unitById[id]!), file, objectPosition, mobileObjectPosition);
    }
    expectArt(buildingAtmosphereArt(CORE.buildingById[82]!), 'building-fortress.webp', '70% 10%', '68% 12%');
    expectArt(buildingAtmosphereArt(CORE.buildingById[109]!), 'building-economy.webp', '66% 78%', '66% 80%');
    expectArt(techAtmosphereArt(), 'tech-research.webp', '68% 72%', '68% 70%');
  });

  it('enforces local atmosphere image size budgets', () => {
    expect(statSync('public/img/atmosphere/unit-77.webp').size).toBeLessThanOrEqual(100 * 1024);
    const files = readdirSync('public/img/atmosphere').filter((file) => file.endsWith('.webp'));
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      expect(statSync(`public/img/atmosphere/${file}`).size, file).toBeLessThanOrEqual(150 * 1024);
    }
  });
});
