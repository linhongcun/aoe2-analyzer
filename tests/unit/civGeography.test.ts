// Issue 1646: 56 文明历史地理坐标与六大区档案契约单测
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { isPublicSourceText } from '../../src/content/schema/policy.mjs';

interface RegionCamera {
  lat: number;
  lng: number;
  altitude: number;
}

interface RegionEntry {
  id: string;
  zh: string;
  camera: RegionCamera;
}

interface CivGeoEntry {
  lat: number;
  lng: number;
  landmark: string;
  region: string;
  era: string;
  note: string;
}

interface CivGeographyDoc {
  schemaVersion: number;
  checkedOn: string;
  regions: RegionEntry[];
  civs: Record<string, CivGeoEntry>;
}

const GEO_PATH = 'data/content/civ-geography.json';
const rawText = readFileSync(GEO_PATH, 'utf8');
const geo = JSON.parse(rawText) as CivGeographyDoc;
const gameCivs = JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { en: string; zh: string }[];

const EXPECTED_REGIONS: readonly { id: string; zh: string; count: number }[] = [
  { id: 'west-north-europe', zh: '西欧与北欧', count: 13 },
  { id: 'east-europe-steppe', zh: '东欧与欧亚草原', count: 11 },
  { id: 'east-asia', zh: '东亚', count: 9 },
  { id: 'middle-east-africa', zh: '中东与非洲', count: 9 },
  { id: 'south-southeast-asia', zh: '南亚与东南亚', count: 8 },
  { id: 'americas', zh: '美洲', count: 6 },
];

const EARTH_RADIUS_KM = 6371;

function haversineKm(a: Pick<CivGeoEntry, 'lat' | 'lng'>, b: Pick<CivGeoEntry, 'lat' | 'lng'>): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function isTwoDecimals(value: number): boolean {
  return Number.isFinite(value) && Math.round(value * 100) / 100 === value;
}

function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

describe('Issue 1646 56 文明历史地理坐标与六大区档案', () => {
  it('顶层元数据合法且 56 文明键与 civs.json 严格一一对应并按字母序排列', () => {
    expect(geo.schemaVersion).toBe(1);
    expect(isValidIsoCalendarDate(geo.checkedOn)).toBe(true);

    const gameKeys = gameCivs.map((c) => c.en);
    const geoKeys = Object.keys(geo.civs);
    expect(gameKeys).toHaveLength(56);
    expect(geoKeys).toHaveLength(56);
    expect(geoKeys).toEqual(gameKeys);
    expect(geoKeys).toEqual([...geoKeys].sort());
  });

  it('不引入外链 URL 或 Issue 335 来源日期键，规避非递归扫描冲突', () => {
    const bannedKeys = new Set(['url', 'href', 'source', 'date', 'published', 'publishedAt', 'updatedAt']);
    const hitKeys: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (Array.isArray(node)) {
        node.forEach((item, index) => walk(item, `${path}[${index}]`));
        return;
      }
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (bannedKeys.has(key)) hitKeys.push(`${path}.${key}`);
        walk(value, `${path}.${key}`);
      }
    };
    walk(geo, '');
    expect(hitKeys).toEqual([]);
    expect(rawText).not.toMatch(/https?:\/\/|file:\/\/|javascript:/i);
  });

  it('全部 56 文明经纬度范围与两位小数合法，1,540 对球面大圆距离均不小于 80 km', () => {
    const keys = Object.keys(geo.civs);
    for (const en of keys) {
      const entry = geo.civs[en]!;
      expect(entry.lat, `${en}.lat`).toBeGreaterThanOrEqual(-90);
      expect(entry.lat, `${en}.lat`).toBeLessThanOrEqual(90);
      expect(entry.lng, `${en}.lng`).toBeGreaterThanOrEqual(-180);
      expect(entry.lng, `${en}.lng`).toBeLessThanOrEqual(180);
      expect(isTwoDecimals(entry.lat), `${en}.lat 两位小数`).toBe(true);
      expect(isTwoDecimals(entry.lng), `${en}.lng 两位小数`).toBe(true);
    }

    const pairs: { a: string; b: string; km: number }[] = [];
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = keys[i]!;
        const b = keys[j]!;
        pairs.push({ a, b, km: haversineKm(geo.civs[a]!, geo.civs[b]!) });
      }
    }
    expect(pairs).toHaveLength((56 * 55) / 2);
    pairs.sort((x, y) => x.km - y.km);

    const closest = pairs[0]!;
    expect(closest.km).toBeGreaterThanOrEqual(80);
    expect([closest.a, closest.b]).toEqual(['Britons', 'Saxons']);
    expect(closest.km).toBeGreaterThan(95);
    expect(closest.km).toBeLessThan(97);
    expect(pairs.filter((p) => p.km < 400)).toHaveLength(10);

    const gothsNearest = pairs.find((p) => p.a === 'Goths' || p.b === 'Goths')!;
    expect(gothsNearest.km).toBeGreaterThanOrEqual(400);
    expect([gothsNearest.a, gothsNearest.b]).toEqual(['Goths', 'Slavs']);
  });

  it('六大区有序定义、成员计数 13/11/9/9/8/6 且飞镜中心落于本区包围盒内', () => {
    expect(geo.regions.map((r) => r.id)).toEqual(EXPECTED_REGIONS.map((r) => r.id));
    expect(geo.regions.map((r) => r.zh)).toEqual(EXPECTED_REGIONS.map((r) => r.zh));

    const membersByRegion = new Map<string, CivGeoEntry[]>();
    for (const region of geo.regions) membersByRegion.set(region.id, []);
    for (const entry of Object.values(geo.civs)) {
      const bucket = membersByRegion.get(entry.region);
      expect(bucket, `未知大区 ${entry.region}`).toBeDefined();
      bucket!.push(entry);
    }

    let total = 0;
    for (const expected of EXPECTED_REGIONS) {
      const region = geo.regions.find((r) => r.id === expected.id)!;
      const members = membersByRegion.get(expected.id)!;
      expect(members, expected.id).toHaveLength(expected.count);
      total += members.length;

      const minLat = Math.min(...members.map((m) => m.lat));
      const maxLat = Math.max(...members.map((m) => m.lat));
      const minLng = Math.min(...members.map((m) => m.lng));
      const maxLng = Math.max(...members.map((m) => m.lng));
      expect(region.camera.lat, `${expected.id}.camera.lat`).toBeGreaterThanOrEqual(minLat);
      expect(region.camera.lat, `${expected.id}.camera.lat`).toBeLessThanOrEqual(maxLat);
      expect(region.camera.lng, `${expected.id}.camera.lng`).toBeGreaterThanOrEqual(minLng);
      expect(region.camera.lng, `${expected.id}.camera.lng`).toBeLessThanOrEqual(maxLng);
      expect(region.camera.altitude, `${expected.id}.camera.altitude`).toBeGreaterThanOrEqual(0.8);
      expect(region.camera.altitude, `${expected.id}.camera.altitude`).toBeLessThanOrEqual(3.0);
    }
    expect(total).toBe(56);
  });

  it('锁定 11 组易歧义与高敏感文明的历史地理锚点与大区归属', () => {
    const anchors: readonly [string, string, number, number, string][] = [
      ['Chinese', '长安（西安）', 34.26, 108.94, 'east-asia'],
      ['Wei', '洛阳', 34.62, 112.45, 'east-asia'],
      ['Shu', '成都', 30.66, 104.07, 'east-asia'],
      ['Wu', '建业（南京）', 32.06, 118.8, 'east-asia'],
      ['Saxons', '温彻斯特', 51.06, -1.31, 'west-north-europe'],
      ['Britons', '伦敦', 51.51, -0.13, 'west-north-europe'],
      ['Varangians', '大诺夫哥罗德', 58.52, 31.27, 'east-europe-steppe'],
      ['Slavs', '基辅', 50.45, 30.52, 'east-europe-steppe'],
      ['Vikings', '特隆赫姆', 63.43, 10.39, 'west-north-europe'],
      ['Danes', '罗斯基勒', 55.64, 12.08, 'west-north-europe'],
      ['Goths', '黑海西北岸（第聂伯河下游）', 46.63, 32.62, 'east-europe-steppe'],
      ['Turks', '科尼亚', 37.87, 32.48, 'middle-east-africa'],
      ['Italians', '热那亚', 44.41, 8.93, 'west-north-europe'],
      ['Armenians', '阿尼', 40.51, 43.57, 'middle-east-africa'],
      ['Persians', '伊斯法罕', 32.65, 51.67, 'middle-east-africa'],
      ['Saracens', '开罗', 30.04, 31.24, 'middle-east-africa'],
      ['Tatars', '撒马尔罕', 39.65, 66.98, 'east-europe-steppe'],
    ];
    for (const [en, landmark, lat, lng, region] of anchors) {
      const entry = geo.civs[en]!;
      expect(entry.landmark, `${en}.landmark`).toBe(landmark);
      expect(entry.lat, `${en}.lat`).toBe(lat);
      expect(entry.lng, `${en}.lng`).toBe(lng);
      expect(entry.region, `${en}.region`).toBe(region);
    }
    expect(geo.civs.Saxons!.lng).toBeLessThan(0);
    expect(geo.civs.Armenians!.note).toContain('奇里乞亚');
    expect(haversineKm(geo.civs.Varangians!, geo.civs.Slavs!)).toBeGreaterThan(850);
    expect(haversineKm(geo.civs.Vikings!, geo.civs.Danes!)).toBeGreaterThan(800);
    expect(haversineKm(geo.civs.Turks!, geo.civs.Byzantines!)).toBeGreaterThan(400);
    expect(haversineKm(geo.civs.Italians!, geo.civs.Romans!)).toBeGreaterThan(400);
    expect(haversineKm(geo.civs.Persians!, geo.civs.Saracens!)).toBeGreaterThan(1500);
    expect(haversineKm(geo.civs.Tatars!, geo.civs.Cumans!)).toBeGreaterThan(2000);
  });

  it('全部 56 条地标、时期与注记符合字数、简体中文、句号与公开来源卫生规范', () => {
    const civKeys = Object.keys(geo.civs);
    const civKeyPattern = new RegExp(`\\b(?:${civKeys.join('|')})\\b`, 'i');
    const internalPathPattern = /(?:data|src|scripts|tests)\//i;
    const bannedSymbolPattern = /[\u2190-\u21FF\u2600-\u27BF\u2B00-\u2BFF]|[\uD83C-\uDBFF][\uDC00-\uDFFF]/u;

    for (const [en, entry] of Object.entries(geo.civs)) {
      const landmarkLen = [...entry.landmark].length;
      const eraLen = [...entry.era].length;
      const noteLen = [...entry.note].length;

      expect(landmarkLen, `${en}.landmark 长度`).toBeGreaterThanOrEqual(2);
      expect(landmarkLen, `${en}.landmark 长度`).toBeLessThanOrEqual(14);
      expect(eraLen, `${en}.era 长度`).toBeGreaterThanOrEqual(3);
      expect(eraLen, `${en}.era 长度`).toBeLessThanOrEqual(18);
      expect(entry.era, `${en}.era 格式`).toMatch(/^公元 \d+–\d+ (?:世纪|年)$/);
      expect(noteLen, `${en}.note 长度`).toBeGreaterThanOrEqual(15);
      expect(noteLen, `${en}.note 长度`).toBeLessThanOrEqual(60);
      expect(entry.note.endsWith('。'), `${en}.note 句号结尾`).toBe(true);

      for (const [field, value] of [
        ['landmark', entry.landmark],
        ['era', entry.era],
        ['note', entry.note],
      ] as const) {
        expect(value, `${en}.${field} 含汉字`).toMatch(/\p{Script=Han}/u);
        expect(value, `${en}.${field} 无首尾空白或换行`).toBe(value.trim());
        expect(value, `${en}.${field} 无换行`).not.toMatch(/[\r\n]/);
        expect(value, `${en}.${field} 无拉丁字母`).not.toMatch(/[A-Za-z]/);
        expect(value, `${en}.${field} 无英文文明键`).not.toMatch(civKeyPattern);
        expect(value, `${en}.${field} 无内部路径`).not.toMatch(internalPathPattern);
        expect(value, `${en}.${field} 无外链 URL`).not.toMatch(/https?:\/\/|file:\/\/|javascript:/i);
        expect(value, `${en}.${field} 无禁用符号`).not.toMatch(bannedSymbolPattern);
        expect(isPublicSourceText(value), `${en}.${field} 通过 sourceText`).toBe(true);
      }
    }
  });

  it('通过 content-schema 严格校验，并拒绝结构、范围、排序、外链与内部路径突变', () => {
    expect(validateDocument(GEO_PATH, geo)).toEqual({ valid: true, problems: [] });

    const mutate = (fn: (copy: Record<string, unknown>) => void): boolean => {
      const copy = structuredClone(geo) as unknown as Record<string, unknown>;
      fn(copy);
      return validateDocument(GEO_PATH, copy).valid;
    };

    expect(mutate((d) => (d.schemaVersion = 2))).toBe(false);
    expect(mutate((d) => (d.checkedOn = '2026-02-30'))).toBe(false);
    expect(mutate((d) => (d.url = 'https://example.com'))).toBe(false);
    expect(mutate((d) => (d.date = '2026-11-29'))).toBe(false);
    expect(mutate((d) => (d.publishedAt = '2026-11-29'))).toBe(false);
    expect(mutate((d) => (d.updatedAt = '2026-11-29'))).toBe(false);
    expect(mutate((d) => (d.regions as RegionEntry[]).pop())).toBe(false);
    expect(
      mutate((d) => {
        const list = d.regions as RegionEntry[];
        [list[0], list[1]] = [list[1]!, list[0]!];
      }),
    ).toBe(false);
    expect(mutate((d) => ((d.regions as RegionEntry[])[0]!.camera.altitude = 0.79))).toBe(false);
    expect(mutate((d) => ((d.regions as RegionEntry[])[0]!.camera.altitude = 3.01))).toBe(false);
    expect(mutate((d) => delete (d.civs as Record<string, unknown>).Wu)).toBe(false);
    expect(
      mutate((d) => {
        const map = d.civs as Record<string, CivGeoEntry>;
        map.Atlanteans = structuredClone(map.Wu!);
      }),
    ).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.lat = 91))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.lng = -181))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.region = 'antarctica'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, Record<string, unknown>>).Chinese!.clusterId = 'east-asia-core'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.note = '长安见 https://example.com 资料介绍历史地理。'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.note = '参见 data/game/civs.json 的历史核心腹地介绍。'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.note = '提交 075ead2 记录的长安历史地理核心腹地介绍。'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.note = '以关中长安与中原腹地为文脉枢纽历代延续发展'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.note = '以关中长安为历史核心地理枢。'))).toBe(false);
    expect(mutate((d) => ((d.civs as Record<string, CivGeoEntry>).Chinese!.landmark = '一二三四五六七八九十一二三四五'))).toBe(false);
  });
});
