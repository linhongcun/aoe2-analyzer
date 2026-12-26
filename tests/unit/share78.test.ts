import { describe, expect, it } from 'vitest';
import { loadCore } from '../../src/data';
import { CIV_SHARE_META } from '../../src/data/civShareMeta';
import { PAGE_META, pageKey as legacyPageKey, sharePageUrl as legacyShareUrl } from '../../src/domain/sharePage';
import { canonicalMetaKey, pageKey, resolvePageMetaSync, sharePageUrl, SITE_NAME } from '../../src/domain/shareUrl';

it('真实路径分享保留 PK 参数、子路径和开局设置', () => {
  const base = 'https://example.com/aoe2-analyzer/';
  expect(sharePageUrl('/duel', '?a=38.Franks.3&b=329.Berbers.3&na=20&nb=10', base)).toBe(base + 'duel/?a=38.Franks.3&b=329.Berbers.3&na=20&nb=10');
  expect(sharePageUrl('/builds', '?civ=Franks&house=0', base)).toBe(base + 'sandbox/?civ=Franks&house=0');
  expect(sharePageUrl('/sandbox', '?civ=Franks&house=0', base)).toBe(base + 'sandbox/?civ=Franks&house=0');
  expect(pageKey('/sandbox', '?bo=scouts-18')).toBe('/sandbox');
  expect(pageKey('/unit/38/Franks')).toBe('/unit/38');
  expect(sharePageUrl('/unit/38/Franks', '', base)).toBe(base + 'unit/38/#/unit/38/Franks');
  expect(legacyShareUrl('/duel', '?a=1', base)).toBe(sharePageUrl('/duel', '?a=1', base));
  expect(legacyPageKey('/builds')).toBe('/sandbox');
  expect(SITE_NAME).toBe('帝国时代 II 分析器');
});

it('每类详情具备原始元数据和带含义的三项分享数字', () => {
  for (const route of ['/unit/38', '/tech/375', '/civ/Franks']) {
    expect(PAGE_META[route]!.stats).toHaveLength(3);
    expect(PAGE_META[route]!.description.length).toBeGreaterThan(10);
    expect(PAGE_META[route]!.icon).toMatch(/^img\//);
  }
  expect(PAGE_META['/civ/Franks']!.note).toContain('不代表胜率');
  expect(PAGE_META['/civ/Franks/bonus/team']!.title).toBe('法兰克团队加成');
});

describe('shareUrl 零 JSON 派生与 13 条 URL 边界对账（issue 2624）', () => {
  it('855 个标准键（含 5 个 u.form 变体）派生结果与 page-metadata.json 零差异，civ-share-meta 同步', async () => {
    const core = await loadCore();
    const keys = Object.keys(PAGE_META);
    expect(keys.length).toBe(855);
    for (const key of keys) {
      const expected = PAGE_META[key]!;
      const actual = resolvePageMetaSync(key, core, 188329);
      expect(actual.resolved, key).toBe(true);
      expect(actual.key, key).toBe(key);
      expect(actual.meta.title, key).toBe(expected.title);
      expect(actual.meta.description, key).toBe(expected.description);
      if (expected.kind === 'civ' || expected.kind === 'build') {
        expect(actual.meta.kind, key).toBe(expected.kind);
      }
    }
    for (const formId of [1252, 1253, 1738, 1740, 1980]) {
      const key = `/unit/${formId}`;
      expect(resolvePageMetaSync(key, core, 188329).meta.title).toBe(PAGE_META[key]!.title);
    }
    expect(Object.keys(CIV_SHARE_META).length).toBe(56);
    for (const [en, entry] of Object.entries(CIV_SHARE_META)) {
      const full = PAGE_META[`/civ/${en}`]!;
      expect(entry.title).toBe(full.title);
      expect(entry.icon).toBe(full.icon);
      expect(entry.stats).toEqual(full.stats);
      expect(entry.note).toBe(full.note);
    }
  });

  it('区分 pageKey 与 canonicalMetaKey 的 13 条大小写折叠/无效 ID 边界', async () => {
    await loadCore();
    const cases: readonly (readonly [string | undefined, string, string, string])[] = [
      [undefined, '/civ/franks', '/', '/civ/Franks'],
      [undefined, '/civ/FRANKS/bonus/0', '/', '/civ/Franks/bonus/0'],
      [undefined, '/civ/franks/bonus/TEAM', '/', '/civ/Franks/bonus/team'],
      [undefined, '/civ/franks/bonus/999', '/', '/'],
      [undefined, '/builds', '/sandbox', '/sandbox'],
      ['/builds', '/builds', '/sandbox', '/sandbox'],
      ['/game-clock', '/GAME-CLOCK', '/', '/game-clock'],
      [undefined, '/PRODUCTION', '/', '/production'],
      [undefined, '/unit/4/extra/cfg', '/unit/4', '/unit/4'],
      ['/unit/:id', '/unit/1980', '/unit/1980', '/unit/1980'],
      [undefined, '/tech/999999', '/', '/'],
      [undefined, '/building/999999', '/', '/'],
      [undefined, '/nonexistent-404', '/', '/'],
    ];
    for (const [pattern, pathname, expPageKey, expCanonKey] of cases) {
      expect(pageKey(pathname), `pageKey(${pathname})`).toBe(expPageKey);
      expect(canonicalMetaKey(pattern, pathname), `canon(${pattern},${pathname})`).toBe(expCanonKey);
    }
    const base = 'https://example.com/aoe2-analyzer/';
    expect(sharePageUrl('/unit/4/extra/cfg', '', base)).toBe(`${base}unit/4/#/unit/4/extra/cfg`);
    expect(resolvePageMetaSync('/tech/999999').key).toBe('/');
    expect(resolvePageMetaSync('/building/999999').key).toBe('/');
  });
});
