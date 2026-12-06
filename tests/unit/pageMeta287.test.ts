import { describe, expect, it } from 'vitest';
import { canonicalMetaKey, pageKey, sharePageUrl } from '../../src/domain/sharePage';

const base = 'https://example.com/aoe2-analyzer/';

describe('页面元信息跟随匹配到的路由 #287', () => {
  it('静态页用路由 pattern，不看地址栏大小写', () => {
    for (const [pattern, alias] of [
      ['/construction', '/CONSTRUCTION'],
      ['/duel', '/DUEL'],
      ['/market', '/MARKET'],
    ] as const) {
      expect(canonicalMetaKey(pattern, alias)).toBe(pattern);
      expect(pageKey(alias)).toBe('/');
      expect(sharePageUrl(alias, '', base, pattern)).toBe(`${base}${pattern.slice(1)}/`);
    }
  });

  it('带参数的页面仍指向具体条目', () => {
    expect(canonicalMetaKey('/unit/*', '/unit/38/Franks')).toBe('/unit/38');
    expect(canonicalMetaKey('/civ/:en', '/civ/Franks')).toBe('/civ/Franks');
    expect(canonicalMetaKey('/builds', '/BUILDS', '?bo=scouts-18')).toBe('/sandbox/scouts-18');
    expect(canonicalMetaKey('/sandbox', '/SANDBOX', '?bo=scouts-18')).toBe('/sandbox/scouts-18');
    expect(canonicalMetaKey('/sandbox', '/sandbox', '?mode=ab&bo=scouts-18')).toBe('/sandbox');
    expect(canonicalMetaKey('/builds', '/builds', '')).toBe('/sandbox');
    expect(sharePageUrl('/CONSTRUCTION', '?civ=Franks', base, '/construction')).toBe(`${base}construction/?civ=Franks`);
  });
});
