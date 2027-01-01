import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { customCivSummary } from '../../src/features/builds/custom/customCivSummary';

const FALLBACK = '该文明通用经济机制已计入模拟；特殊机制缺口会在结果区明确提示。';
const NO_CIV = '未选择文明时按通用文明计算；建筑、科技与兵种仍按通用科技树过滤。';
const CURATED_CIVS = [
  'Bengalis', 'Khmer', 'Huns', 'Armenians', 'Georgians', 'Bulgarians',
  'Chinese', 'Mayans', 'Saracens', 'Turks', 'Bohemians', 'Hindustanis',
] as const;

const EXPECTED_44: Record<string, number[]> = {
  Aztecs: [0, 1], Berbers: [0], Britons: [0, 1], Burgundians: [0],
  Burmese: [0], Byzantines: [3], Celts: [0], Cumans: [0, 2],
  Danes: [0], Dravidians: [0, 1], Ethiopians: [0], Franks: [0, 1],
  Goths: [0, 1], Gurjaras: [0, 1], Incas: [0, 1], Italians: [0, 4],
  Japanese: [0, 3], Jurchens: [0], Khitans: [0], Koreans: [0],
  Lithuanians: [0], Magyars: [], Malay: [0, 3], Malians: [0, 1],
  Mapuche: [0], Mongols: [0], Muisca: [0, 1], Persians: [0, 1],
  Poles: [0, 2], Portuguese: [0], Romans: [0], Saxons: [0],
  Shu: [0], Sicilians: [0, 1], Slavs: [0], Spanish: [0, 1],
  Tatars: [0, 2], Teutons: [0], Tupi: [0], Varangians: [0],
  Vietnamese: [1], Vikings: [0], Wei: [0], Wu: [0],
};

const POSITIVE_KEYS = [
  'Berbers-0', 'Cumans-2', 'Japanese-3', 'Muisca-1',
  'Persians-1', 'Sicilians-4', 'Wu-0', 'Gurjaras-1',
];

const TRAP_KEYS = [
  'Aztecs-3', 'Byzantines-0', 'Celts-1', 'Danes-1', 'Goths-3', 'Incas-3',
  'Lithuanians-2', 'Magyars-0', 'Mapuche-1', 'Mapuche-3', 'Mapuche-4', 'Poles-1',
  'Saxons-1', 'Teutons-1', 'Tupi-1', 'Tupi-2', 'Varangians-2', 'Vietnamese-0',
];

const civByEn = (en: string) => civs.find((c) => c.en === en)!;
const singleLine = (key: string) => {
  const [en, idx] = key.split('-');
  const base = civByEn(en!);
  const line = base.bon[Number(idx)]!;
  return { line, out: customCivSummary({ ...base, en: `__probe_${key}`, bon: [line] }) };
};

describe('customCivSummary 沙盘步骤 01 文明摘要规则（#2793）', () => {
  it('覆盖全 56 国：12 国精编与 44 国精确索引，含 Magyars 兜底与无文明提示', () => {
    expect(customCivSummary(null)).toEqual([NO_CIV]);
    expect(customCivSummary(undefined)).toEqual([NO_CIV]);
    expect(Object.keys(EXPECTED_44)).toHaveLength(44);
    expect(CURATED_CIVS.length + Object.keys(EXPECTED_44).length).toBe(civs.length);
    for (const en of CURATED_CIVS) {
      const out = customCivSummary(civByEn(en));
      expect(out.length, en).toBeGreaterThanOrEqual(1);
      expect(out, en).not.toEqual([FALLBACK]);
    }
    for (const [en, idxs] of Object.entries(EXPECTED_44)) {
      const c = civByEn(en);
      const want = idxs.length ? idxs.map((i) => c.bon[i]!) : [FALLBACK];
      expect(customCivSummary(c), en).toEqual(want);
    }
    expect(customCivSummary(civByEn('Magyars'))).toEqual([FALLBACK]);
  });

  it('7 条正向混合句与 Gurjaras-1 逐条命中；18 条陷阱句逐条回落兜底', () => {
    for (const key of POSITIVE_KEYS) {
      const { line, out } = singleLine(key);
      expect(out, key).toEqual([line]);
    }
    for (const key of TRAP_KEYS) {
      const { out } = singleLine(key);
      expect(out, key).toEqual([FALLBACK]);
    }
  });

  it('全 56 国实际摘要均不超过 2 条且不含纯战斗词泄漏', () => {
    const pureCombat = /攻击|伤害|护甲|射程|狼群|窃取|抢掠|[击战]败|徒步士兵|敌方|驻扎容量|村民.*驻扎|铁匠铺|可以训练|(?:恢复|建筑).*生命值/;
    for (const c of civs) {
      const out = customCivSummary(c);
      expect(out.length, c.en).toBeGreaterThanOrEqual(1);
      expect(out.length, c.en).toBeLessThanOrEqual(2);
      if (!(CURATED_CIVS as readonly string[]).includes(c.en)) {
        for (const line of out) expect(pureCombat.test(line), `${c.en}: ${line}`).toBe(false);
      }
    }
  });
});
