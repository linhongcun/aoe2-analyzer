/**
 * Consolidated search, pinyin & build-order aliases, pageRegistry/route retirement & suggestions,
 * simRoute/sharePage URLs, cross-deploy chunk recovery, platform, qtyStepper, AgePicker & atmosphere art tests
 * (#36 / #162 / #286 / #287 / #290 / #291 / #549 / #601 / #891 / #1281 / #1753 / #1771 / #1772 / #1790 / #1942).
 */
import { readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILD_ALIAS_ROWS, BUILD_ALIASES } from '../../src/data/aliases';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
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
import { norm, score, search, TIER, type SearchItem } from '../../src/domain/search';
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
      { kind: 'build', id: 'fast-castle-boom', zh: '直城爆经济', en: 'Fast Castle Boom', href: '/builds?bo=fast-castle-boom', sub: '', aliases: BUILD_ALIASES['fast-castle-boom'] ?? [] },
    ];
    expect([norm('  Paladin '), TIER.exact > TIER.alias]).toEqual(['paladin', true]);
    expect(score(sample[0]!, '游侠')).toBeGreaterThan(score(sample[0]!, 'yx'));
    expect(search(sample, '圣骑士')[0]?.id).toBe('569');
    expect(search(sample, 'yx')[0]?.id).toBe('569');
    expect(BUILD_ALIAS_ROWS.length).toBeGreaterThan(0);
    for (const id of Object.keys(BUILD_ALIASES)) {
      expect(buildOrders.some((b) => b.id === id), id).toBe(true);
    }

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
